// Optional last step of automatic categorization: Claude maps merchants the
// app does not know to the household's expense columns. Server only.
//
// Off unless the deployment sets ANTHROPIC_API_KEY, and then only for
// households with a member in AI_CATEGORIZE_EMAILS (the key's owner pays
// per request; guests and strangers must not spend it). Decided with Edu
// 2026-12-16: free and local first, Claude only when he adds a key.
//
// What leaves the app: merchant names (as shown in the inbox, e.g. "REWE"
// or the shop behind a PayPal debit) and the column names. No amounts,
// dates, IBANs, purposes or user data. Each merchant is asked once per
// household (MerchantGuess); a confident answer becomes a CategoryRule,
// so the next booking of that merchant needs no request.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { type Prisma, type PrismaClient } from "@prisma/client";
import { after } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { INBOX_WHERE } from "@/lib/transaction-inbox";
import { applyRules } from "@/lib/transactions";
import { displayName, findColumnByName, merchantKey } from "@/lib/transaction-rules";

type Db = PrismaClient | Prisma.TransactionClient;

/** Default model; AI_CATEGORIZE_MODEL overrides it (e.g. claude-haiku-5-5, cheaper). */
export const DEFAULT_MODEL = "claude-opus-5-5";
/** Merchants per request. A first sync rarely has more distinct ones. */
export const MAX_MERCHANTS = 200;

export type AiConfig = { apiKey: string; model: string; allowedEmails: ReadonlySet<string> };

export function aiConfig(env: Record<string, string | undefined> = process.env): AiConfig | null {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    model: env.AI_CATEGORIZE_MODEL?.trim() || DEFAULT_MODEL,
    allowedEmails: new Set(
      (env.AI_CATEGORIZE_EMAILS ?? "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  };
}

const Answer = z.object({
  assignments: z.array(
    z.object({
      /** Index into the merchant list. */
      i: z.number().int(),
      /** Exact column name, or null when unsure. */
      column: z.string().nullable(),
    }),
  ),
});

/** The request body, built from merchant names and column names only. */
export function buildPrompt(merchants: readonly string[], columns: readonly string[]): string {
  return [
    "Ordne Händler aus deutschen Kontoauszügen den Ausgaben-Spalten eines privaten Haushaltsbudgets zu.",
    `Spalten: ${columns.map((c) => JSON.stringify(c)).join(", ")}`,
    "Gib für jeden Händler den exakten Spaltennamen zurück, oder null, wenn du nicht sicher bist",
    "(unbekannter Händler, mehrdeutig, oder keine Spalte passt). Lieber null als raten.",
    "",
    "Händler:",
    ...merchants.map((m, i) => `${i}: ${m}`),
  ].join("\n");
}

/** Keeps only answers that name a real column, keyed by merchant index. */
export function parseAnswers(
  answer: z.infer<typeof Answer> | null,
  merchantCount: number,
  columns: readonly string[],
): Map<number, string | null> {
  const result = new Map<number, string | null>();
  for (const a of answer?.assignments ?? []) {
    if (a.i < 0 || a.i >= merchantCount || result.has(a.i)) continue;
    const column = a.column ? findColumnByName(columns.map((name) => ({ name })), a.column) : null;
    result.set(a.i, column?.name ?? null);
  }
  return result;
}

export type Classify = (merchants: string[], columns: string[]) => Promise<Map<number, string | null>>;

/** The real Claude call. Low effort: this is a lookup, not a puzzle. */
export function claudeClassifier(config: AiConfig): Classify {
  const client = new Anthropic({ apiKey: config.apiKey, timeout: 45_000, maxRetries: 1 });
  return async (merchants, columns) => {
    const response = await client.messages.parse({
      model: config.model,
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(Answer) },
      messages: [{ role: "user", content: buildPrompt(merchants, columns) }],
    });
    if (response.stop_reason === "refusal") return new Map();
    return parseAnswers(response.parsed_output, merchants.length, columns);
  };
}

/** May this household spend the key? */
async function householdAllowed(db: Db, householdId: string, config: AiConfig): Promise<boolean> {
  if (config.allowedEmails.size === 0) return false;
  const members = await db.membership.findMany({
    where: { householdId },
    select: { user: { select: { email: true, isGuest: true } } },
  });
  if (members.some((m) => m.user.isGuest)) return false;
  return members.some((m) => config.allowedEmails.has(m.user.email.trim().toLowerCase()));
}

/**
 * Asks Claude about expense merchants in the inbox that have no rule and
 * were never asked, and stores the answers (rules + guesses). Returns how
 * many rules it created; the caller applies them. Never throws: without
 * Claude the rows simply stay in the inbox.
 */
export async function learnRulesWithClaude(
  db: Db,
  householdId: string,
  deps: { config?: AiConfig | null; classify?: Classify } = {},
): Promise<number> {
  const config = deps.config === undefined ? aiConfig() : deps.config;
  if (!config || !(await householdAllowed(db, householdId, config))) return 0;

  const [rows, rules, guesses, latestMonth] = await Promise.all([
    db.transaction.findMany({
      where: { householdId, ...INBOX_WHERE, amount: { lt: 0 } },
      select: { counterparty: true, purpose: true },
      orderBy: { bookingDate: "desc" },
    }),
    db.categoryRule.findMany({ where: { householdId }, select: { key: true } }),
    db.merchantGuess.findMany({ where: { householdId }, select: { key: true } }),
    db.month.findFirst({
      where: { householdId, isTemplate: false },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      select: { columns: { select: { name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
    }),
  ]);
  const columns = latestMonth?.columns.map((c) => c.name) ?? [];
  if (columns.length === 0) return 0;

  const known = new Set([...rules.map((r) => r.key), ...guesses.map((g) => g.key)]);
  const merchants = new Map<string, { name: string; label: string }>();
  for (const r of rows) {
    const key = merchantKey(r.counterparty, r.purpose);
    if (!key || known.has(key) || merchants.has(key)) continue;
    const name = displayName(r.counterparty, r.purpose);
    if (!name) continue;
    merchants.set(key, { name: name.slice(0, 80), label: r.counterparty ?? name });
    if (merchants.size >= MAX_MERCHANTS) break;
  }
  if (merchants.size === 0) return 0;

  const entries = Array.from(merchants.entries());
  let answers: Map<number, string | null>;
  try {
    const classify = deps.classify ?? claudeClassifier(config);
    answers = await classify(
      entries.map(([, m]) => m.name),
      columns,
    );
  } catch (error) {
    // Status only: the request held merchant names.
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    console.warn("Claude categorization failed", status ?? (error instanceof Error ? error.name : "unknown"));
    return 0;
  }

  let created = 0;
  for (const [i, [key, m]] of entries.entries()) {
    if (!answers.has(i)) continue; // not answered: ask again next time
    const columnName = answers.get(i) ?? null;
    await db.merchantGuess.upsert({
      where: { householdId_key: { householdId, key } },
      create: { householdId, key, columnName },
      update: { columnName },
    });
    if (!columnName) continue;
    // Never replace a rule someone made in the meantime.
    const res = await db.categoryRule.createMany({
      data: [{ householdId, key, label: m.label, ignore: false, section: "EXPENSE", columnName }],
      skipDuplicates: true,
    });
    created += res.count;
  }
  return created;
}

/**
 * Runs the Claude step after the response is sent (a request can take tens
 * of seconds; the sync or import must not wait for it). New rules land in
 * the inbox right away; the page shows them on its next load. No-op
 * without ANTHROPIC_API_KEY. Call from server actions only.
 */
export function scheduleClaudeCategorization(householdId: string): void {
  if (!aiConfig()) return;
  after(async () => {
    const learned = await learnRulesWithClaude(prisma, householdId);
    if (learned > 0) await applyRules(prisma, householdId);
  });
}
