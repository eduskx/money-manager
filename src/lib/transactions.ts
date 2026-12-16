// Transactions ("Umsätze"): import, rules, assignment, and the actual
// amounts ("Ist") per month. Server only (Prisma).
//
// Callers check authorization first: every function here takes a
// householdId the caller has already verified (see transaction-actions.ts)
// and never reads a row outside that household.
//
// The plan is untouched by everything in this file. Entries stay the plan;
// transactions are what really happened, shown next to it.

import {
  Prisma,
  Section,
  TransactionKind,
  TransactionSource,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  decodeCsvBytes,
  parseStatement,
  type ImportedTransaction,
  type ImportSource,
  type TransactionKind as ParsedKind,
} from "@/lib/import";
import {
  merchantKey,
  resolveTarget,
  ruleTarget,
  actualAmount,
  type Assignment,
  type RuleTarget,
} from "@/lib/transaction-rules";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * The inbox ("zu prüfen"): not ignored, and no complete assignment. A
 * deleted month or column nulls the reference, which lands the transaction
 * here again.
 */
export const INBOX_WHERE = {
  ignored: false,
  OR: [{ monthId: null }, { section: null }, { section: Section.EXPENSE, columnId: null }],
} satisfies Prisma.TransactionWhereInput;

const SOURCE: Record<ImportSource, TransactionSource> = {
  "dkb-giro": TransactionSource.DKB_GIRO,
  "dkb-card": TransactionSource.DKB_CARD,
  paypal: TransactionSource.PAYPAL,
};

const KIND: Record<ParsedKind, TransactionKind> = {
  payment: TransactionKind.PAYMENT,
  transfer: TransactionKind.TRANSFER,
  "currency-conversion": TransactionKind.CURRENCY_CONVERSION,
};

/** Rows per INSERT. 500 × 17 columns stays far below Postgres' 65k parameters. */
const INSERT_CHUNK = 500;

/** `YYYY-MM-DD` → a Date at UTC midnight, what a `@db.Date` column stores. */
export function isoToDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function monthOfDate(date: Date): { year: number; month: number } {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function toRow(
  t: ImportedTransaction,
  account: string | null,
  householdId: string,
  userId: string,
): Prisma.TransactionCreateManyInput {
  return {
    householdId,
    createdById: userId,
    source: SOURCE[t.source],
    kind: KIND[t.kind],
    externalId: t.externalId,
    account,
    bookingDate: isoToDate(t.bookingDate),
    valueDate: t.valueDate ? isoToDate(t.valueDate) : null,
    amount: new Prisma.Decimal(t.amountMinor).div(100),
    currency: t.currency,
    counterparty: t.counterparty,
    counterpartyIban: t.counterpartyIban,
    purpose: t.purpose,
    bookingText: t.bookingText,
    // Transfers between own accounts and FX legs are no spending.
    ignored: t.kind !== "payment",
  };
}

export type ImportSummary = {
  source: ImportSource;
  /** Transactions in the file (after skipping pending/invalid rows). */
  total: number;
  /** Newly stored. */
  added: number;
  /** Already stored by an earlier import (same externalId). */
  duplicates: number;
  /** Rows the parser skipped (pending, not completed, memo, invalid). */
  skipped: number;
  /** Of the added ones, assigned right away by a rule. */
  autoAssigned: number;
};

/**
 * Parses an export and stores its transactions in the household. Re-running
 * it with the same or an overlapping file adds nothing twice. Throws
 * `ImportFormatError` for files it does not understand.
 *
 * Not one database transaction on purpose: a failure halfway leaves the
 * stored chunks in place, and retrying is safe because of the dedup key.
 */
export async function importStatement(args: {
  householdId: string;
  userId: string;
  bytes: Uint8Array;
}): Promise<ImportSummary> {
  const parsed = parseStatement(decodeCsvBytes(args.bytes));
  const rows = parsed.transactions.map((t) =>
    toRow(t, parsed.account, args.householdId, args.userId),
  );

  const addedIds: string[] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    const inserted = await prisma.transaction.createManyAndReturn({
      data: rows.slice(i, i + INSERT_CHUNK),
      skipDuplicates: true,
      select: { id: true },
    });
    addedIds.push(...inserted.map((r) => r.id));
  }

  const autoAssigned = addedIds.length
    ? await applyRules(prisma, args.householdId, { transactionIds: addedIds })
    : 0;

  return {
    source: parsed.source,
    total: rows.length,
    added: addedIds.length,
    duplicates: rows.length - addedIds.length,
    skipped: parsed.skipped.length,
    autoAssigned,
  };
}

function assignmentData(a: Assignment, monthId: string | null) {
  return a.ignored
    ? { ignored: true, monthId: null, section: null, columnId: null }
    : { ignored: false, monthId, section: a.section, columnId: a.columnId };
}

/**
 * Applies the household's rules to inbox transactions (all of them, or only
 * the given ids). Already assigned or ignored transactions are never
 * touched: a rule must not overwrite a decision someone made by hand.
 * Returns how many transactions got assigned or ignored.
 */
export async function applyRules(
  db: Db,
  householdId: string,
  opts: { transactionIds?: string[] } = {},
): Promise<number> {
  const rules = await db.categoryRule.findMany({ where: { householdId } });
  if (rules.length === 0) return 0;
  const ruleByKey = new Map(rules.map((r) => [r.key, r]));

  const candidates = await db.transaction.findMany({
    where: {
      householdId,
      ...INBOX_WHERE,
      ...(opts.transactionIds ? { id: { in: opts.transactionIds } } : {}),
    },
    select: { id: true, counterparty: true, purpose: true, bookingDate: true },
  });

  const matched = candidates.flatMap((t) => {
    const key = merchantKey(t.counterparty, t.purpose);
    const rule = key ? ruleByKey.get(key) : undefined;
    const target = rule ? ruleTarget(rule) : null;
    return rule && target ? [{ t, rule, target, ...monthOfDate(t.bookingDate) }] : [];
  });
  if (matched.length === 0) return 0;

  // One query for every month the matches fall into.
  const wanted = new Map(matched.map((m) => [`${m.year}-${m.month}`, m]));
  const months = await db.month.findMany({
    where: {
      householdId,
      isTemplate: false,
      OR: Array.from(wanted.values(), ({ year, month }) => ({ year, month })),
    },
    select: { id: true, year: true, month: true, columns: { select: { id: true, name: true } } },
  });
  const monthByKey = new Map(months.map((m) => [`${m.year}-${m.month}`, m]));

  // Group identical updates so a big import costs a few queries, not one
  // per row.
  const groups = new Map<string, { data: Prisma.TransactionUncheckedUpdateManyInput; ids: string[] }>();
  for (const m of matched) {
    const month = monthByKey.get(`${m.year}-${m.month}`);
    let data: Prisma.TransactionUncheckedUpdateManyInput;
    if (m.target.ignore) {
      data = { ...assignmentData({ ignored: true }, null), ruleId: m.rule.id };
    } else {
      // The month does not exist yet, or lacks the column: stay in the inbox.
      if (!month) continue;
      const assignment = resolveTarget(m.target, month.columns);
      if (!assignment) continue;
      data = { ...assignmentData(assignment, month.id), ruleId: m.rule.id };
    }
    const groupKey = JSON.stringify(data);
    const group = groups.get(groupKey) ?? { data, ids: [] };
    group.ids.push(m.t.id);
    groups.set(groupKey, group);
  }

  let count = 0;
  for (const { data, ids } of groups.values()) {
    const res = await db.transaction.updateMany({
      // Re-check the inbox condition: nobody assigned it in the meantime.
      where: { id: { in: ids }, householdId, ...INBOX_WHERE },
      data,
    });
    count += res.count;
  }
  return count;
}

/** What someone tapped in the inbox. */
export type ManualChoice =
  | { kind: "ignore" }
  | { kind: "section"; section: "INCOME" | "RUECKLAGE" }
  | { kind: "column"; columnId: string };

export type AssignResult =
  | { ok: true; alsoAssigned: number; learned: boolean }
  | { ok: false; reason: "not-found" | "no-month" | "no-column" };

/**
 * Assigns one transaction by hand. By default the transaction counts in the
 * month of its booking date; `month` moves it (e.g. a salary booked on the
 * 28th that is meant for the next month).
 *
 * With `learn`, the choice becomes the rule for the merchant (replacing an
 * older rule) and is applied to the rest of the inbox right away.
 */
export async function assignTransaction(args: {
  householdId: string;
  transactionId: string;
  choice: ManualChoice;
  month?: { year: number; month: number };
  learn: boolean;
}): Promise<AssignResult> {
  const { householdId, choice } = args;

  return prisma.$transaction(async (db) => {
    const t = await db.transaction.findFirst({
      where: { id: args.transactionId, householdId },
      select: { id: true, counterparty: true, purpose: true, bookingDate: true },
    });
    if (!t) return { ok: false, reason: "not-found" } as const;

    let target: RuleTarget;
    if (choice.kind === "ignore") {
      await db.transaction.update({
        where: { id: t.id },
        data: { ...assignmentData({ ignored: true }, null), ruleId: null },
      });
      target = { ignore: true };
    } else {
      const { year, month } = args.month ?? monthOfDate(t.bookingDate);
      const budgetMonth = await db.month.findFirst({
        where: { householdId, isTemplate: false, year, month },
        select: { id: true, columns: { select: { id: true, name: true } } },
      });
      if (!budgetMonth) return { ok: false, reason: "no-month" } as const;

      let assignment: Assignment;
      if (choice.kind === "column") {
        // The column must belong to THIS month of THIS household.
        const column = budgetMonth.columns.find((c) => c.id === choice.columnId);
        if (!column) return { ok: false, reason: "no-column" } as const;
        assignment = { ignored: false, section: "EXPENSE", columnId: column.id };
        target = { ignore: false, section: "EXPENSE", columnName: column.name };
      } else {
        assignment = { ignored: false, section: choice.section, columnId: null };
        target = { ignore: false, section: choice.section };
      }
      await db.transaction.update({
        where: { id: t.id },
        data: { ...assignmentData(assignment, budgetMonth.id), ruleId: null },
      });
    }

    const key = args.learn ? merchantKey(t.counterparty, t.purpose) : null;
    if (!key) return { ok: true, alsoAssigned: 0, learned: false } as const;

    const ruleData = {
      label: t.counterparty ?? key,
      ignore: target.ignore,
      section: target.ignore ? null : target.section,
      columnName: !target.ignore && target.section === "EXPENSE" ? target.columnName : null,
    };
    await db.categoryRule.upsert({
      where: { householdId_key: { householdId, key } },
      create: { householdId, key, ...ruleData },
      update: ruleData,
    });
    const alsoAssigned = await applyRules(db, householdId);
    return { ok: true, alsoAssigned, learned: true } as const;
  });
}

/** Puts a transaction back into the inbox. */
export async function unassignTransaction(householdId: string, transactionId: string) {
  const res = await prisma.transaction.updateMany({
    where: { id: transactionId, householdId },
    data: { ignored: false, monthId: null, section: null, columnId: null, ruleId: null },
  });
  return res.count > 0;
}

export async function countInbox(householdId: string): Promise<number> {
  return prisma.transaction.count({ where: { householdId, ...INBOX_WHERE } });
}

export type MonthActuals = {
  income: number;
  expenses: number;
  ruecklagen: number;
  /** Actual spending per expense column id. */
  byColumn: Record<string, number>;
};

/**
 * The actual amounts ("Ist") of a budget month, from its assigned
 * transactions. Only EUR counts: the budget is in euros, and a foreign
 * PayPal payment has its EUR counterpart booked separately.
 */
export async function loadMonthActuals(monthId: string): Promise<MonthActuals> {
  const sums = await prisma.transaction.groupBy({
    by: ["section", "columnId"],
    where: { monthId, ignored: false, currency: "EUR", section: { not: null } },
    _sum: { amount: true },
  });

  const result: MonthActuals = { income: 0, expenses: 0, ruecklagen: 0, byColumn: {} };
  for (const row of sums) {
    if (!row.section) continue;
    const value = actualAmount(row.section, Number(row._sum.amount ?? 0));
    if (row.section === Section.INCOME) result.income += value;
    else if (row.section === Section.RUECKLAGE) result.ruecklagen += value;
    else if (row.columnId) {
      result.expenses += value;
      result.byColumn[row.columnId] = (result.byColumn[row.columnId] ?? 0) + value;
    }
  }
  return result;
}
