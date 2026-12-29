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
  AutoReason,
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
import { autoCategorize, autoCategorizedCount, revokeStaleMerchantGuesses } from "@/lib/transaction-autocat";
import { assignRefunds } from "@/lib/transaction-refunds";
import { refreshAutoEstimates } from "@/lib/estimate-db";
import { accountFingerprint } from "@/lib/iban-fingerprint";
import { replaceStoredIbans } from "@/lib/iban-fingerprint-db";
import { INBOX_WHERE, NOT_OWN_ACCOUNT } from "@/lib/transaction-inbox";
import { isBeforeStart } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { dropCrossSourceDuplicates, reconcilePaypal } from "@/lib/transaction-reconcile";
import { linkEntries, loadCountingMonth } from "@/lib/entry-links";
import { rememberIncomeMonth } from "@/lib/income-sender";
import { moveStrayBookings } from "@/lib/income-month";
import { applyAccountRoles } from "@/lib/bank/account-roles";
import type { SplitTarget } from "@/lib/split";
import {
  closestColumnByAmount,
  merchantKey,
  transactionTitle,
  resolveTarget,
  ruleTarget,
  actualAmount,
  type Assignment,
  type MerchantNames,
  type RuleTarget,
} from "@/lib/transaction-rules";
import { loadMerchantNames } from "@/lib/merchant-names";
import { loadSectionLabels } from "@/lib/section-labels-db";
import { STANDARD_SECTION_LABELS, type SectionLabels } from "@/lib/section-labels";

type Db = PrismaClient | Prisma.TransactionClient;

export { INBOX_WHERE } from "@/lib/transaction-inbox";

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
  /**
   * Already stored: by an earlier import (same externalId), or by the bank
   * sync of the same account.
   */
  duplicates: number;
  /** Rows the parser skipped (pending, not completed, memo, invalid). */
  skipped: number;
  /** Of the added ones, assigned right away by a rule. */
  autoAssigned: number;
  /** Bank debits paired with their PayPal rows (counted once from now on). */
  reconciled: number;
  /** Of the added ones, still in the inbox after rules and pairing. */
  toReview: number;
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
  return storeStatement(prisma, { ...args, text: decodeCsvBytes(args.bytes) });
}

/** Same as importStatement, for already decoded text and any client (guest seed). */
export async function storeStatement(
  db: Db,
  args: { householdId: string; userId: string; text: string },
): Promise<ImportSummary> {
  const parsed = parseStatement(args.text);
  await replaceStoredIbans(db, args.householdId);
  const rows = parsed.transactions.map((t) =>
    toRow(t, parsed.account, args.householdId, args.userId),
  );

  const { added, autoAssigned, reconciled, toReview } = await insertTransactions(db, args.householdId, rows);

  return {
    source: parsed.source,
    total: rows.length,
    added,
    duplicates: rows.length - added,
    skipped: parsed.skipped.length,
    autoAssigned,
    reconciled,
    toReview,
  };
}

/**
 * Stores rows of one household, skipping every externalId it already has
 * and every booking the other source of the same account already holds
 * (DKB CSV vs. bank sync). Then applies the household's rules to the new
 * rows and pairs PayPal bank debits with their PayPal rows. Shared by the
 * CSV import and the bank sync.
 */
export async function insertTransactions(
  db: Db,
  householdId: string,
  allRows: Prisma.TransactionCreateManyInput[],
): Promise<{ added: number; autoAssigned: number; reconciled: number; toReview: number }> {
  // The one place that stores bookings from a bank: no IBAN gets past it.
  const safeRows = allRows.map((row) => ({
    ...row,
    account: accountFingerprint(householdId, row.account),
    counterpartyIban: accountFingerprint(householdId, row.counterpartyIban),
  }));
  const { rows } = await dropCrossSourceDuplicates(db, householdId, safeRows);
  const addedIds: string[] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    const inserted = await db.transaction.createManyAndReturn({
      data: rows.slice(i, i + INSERT_CHUNK),
      skipDuplicates: true,
      select: { id: true },
    });
    addedIds.push(...inserted.map((r) => r.id));
  }
  if (addedIds.length === 0) return { added: 0, autoAssigned: 0, reconciled: 0, toReview: 0 };
  // Rules first: a PayPal row assigned by the merchant's rule keeps its
  // assignment, and its bank half drops out of the actuals.
  await categorizeInbox(db, householdId);
  const autoAssigned =
    addedIds.length - (await db.transaction.count({ where: { householdId, id: { in: addedIds }, ...INBOX_WHERE } }));
  const reconciled = await reconcilePaypal(db, householdId);
  // Pairing can hand a bank row's assignment to its PayPal row.
  await linkEntries(db, householdId);
  const toReview = await db.transaction.count({
    where: { householdId, id: { in: addedIds }, ...INBOX_WHERE },
  });
  return { added: addedIds.length, autoAssigned, reconciled, toReview };
}

/**
 * Everything automatic for the whole inbox: rules, then the plan and the
 * merchant list (transaction-autocat.ts). Returns how many rows left the
 * inbox. Run after imports, syncs and month imports.
 */
export async function categorizeInbox(db: Db, householdId: string): Promise<number> {
  // Savings accounts leave the budget, transfers to them are recognized.
  await applyAccountRoles(db, householdId);
  // Automatic placements follow the booking month (strict calendar month).
  await moveStrayBookings(db, householdId);
  // Guesses the merchant list no longer backs go back to be decided again.
  await revokeStaleMerchantGuesses(db, householdId);
  // A refund sharing an order number with a purchase goes to its category.
  const refunds = await assignRefunds(db, householdId);
  const byRule = await applyRules(db, householdId);
  const total = refunds + byRule + autoCategorizedCount(await autoCategorize(db, householdId));
  await linkEntries(db, householdId);
  // Automatic Richtwerte follow the spending just assigned.
  await refreshAutoEstimates(db, householdId);
  return total;
}

function assignmentData(a: Assignment, monthId: string | null) {
  // A rule or a person decided: no longer an automatic guess.
  return a.ignored
    ? { ignored: true, monthId: null, section: null, columnId: null, autoReason: null }
    : { ignored: false, monthId, section: a.section, columnId: a.columnId, autoReason: null };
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
    select: { id: true, counterparty: true, purpose: true, amount: true, bookingDate: true, counterpartyIban: true },
  });

  const withRule = candidates.flatMap((t) => {
    const key = merchantKey(t.counterparty, t.purpose);
    const rule = key ? ruleByKey.get(key) : undefined;
    const target = rule ? ruleTarget(rule) : null;
    // An income rule (learned from money in, e.g. a refund) never turns a
    // purchase at the same merchant into negative income.
    if (target && !target.ignore && target.section === "INCOME" && Number(t.amount) < 0) return [];
    return rule && target ? [{ t, key, rule, target }] : [];
  });
  if (withRule.length === 0) return 0;
  // A booking counts for its calendar month, month-end salary for the next
  // month that plans it (salary-month.ts).
  const countsFor = await loadCountingMonth(db, householdId, withRule.map((m) => m.t.bookingDate));
  const matched = withRule.map((m) => ({ ...m, ...countsFor(m.t) }));

  // One query for every month the matches fall into.
  const wanted = new Map(matched.map((m) => [`${m.year}-${m.month}`, m]));
  const start = await loadBudgetStart(db, householdId);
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
    // Before the start point: the automatic step marks it "before the plan".
    if (isBeforeStart(m, start)) continue;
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
 * older rule) and is applied to the rest of the inbox right away. Month-end
 * income put in another `month` teaches the sender's month (income-sender.ts),
 * except for an open booking placed without `learn`.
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
    // A bank row paired with PayPal is not assignable: its PayPal row counts.
    const t = await db.transaction.findFirst({
      // A split original is edited through its parts (transaction-split.ts).
      where: { id: args.transactionId, householdId, matchedToId: null, splitParts: { none: {} } },
      select: { id: true, counterparty: true, purpose: true, amount: true, bookingDate: true, splitFromId: true, counterpartyIban: true, monthId: true },
    });
    if (!t) return { ok: false, reason: "not-found" } as const;
    const key = merchantKey(t.counterparty, t.purpose);
    // Without an explicit month: the month it counts for (month-end salary
    // for the next month, else the booking month).
    const counting = args.month ?? (await loadCountingMonth(db, householdId, [t.bookingDate]))(t);

    let target: RuleTarget;
    if (choice.kind === "ignore") {
      await db.transaction.update({
        where: { id: t.id },
        data: { ...assignmentData({ ignored: true }, null), ruleId: null },
      });
      target = { ignore: true };
    } else {
      const { year, month } = counting;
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

    const remember = async () => {
      if (!args.month || target.ignore || target.section !== "INCOME" || t.splitFromId) return;
      if (args.learn || t.monthId) await rememberIncomeMonth(db, householdId, t, args.month);
    };

    // A part is only a share of the merchant's booking: no rule from it.
    if (!args.learn || !key || t.splitFromId) {
      await remember();
      await linkEntries(db, householdId);
      return { ok: true, alsoAssigned: 0, learned: false } as const;
    }

    const ruleData = {
      label: t.counterparty ?? key,
      ignore: target.ignore,
      section: target.ignore ? null : target.section,
      columnName: !target.ignore && target.section === "EXPENSE" ? target.columnName : null,
      // Income keeps what is known about the sender's month.
      ...(!target.ignore && target.section === "INCOME" ? {} : { monthOffset: 0 }),
    };
    await db.categoryRule.upsert({
      where: { householdId_key: { householdId, key } },
      create: { householdId, key, ...ruleData },
      update: ruleData,
    });
    await remember();
    const alsoAssigned = await applyRules(db, householdId);
    await linkEntries(db, householdId);
    return { ok: true, alsoAssigned, learned: true } as const;
  });
}

/** Puts a transaction back into the inbox. */
export async function unassignTransaction(householdId: string, transactionId: string) {
  const res = await prisma.transaction.updateMany({
    where: { id: transactionId, householdId, matchedToId: null, splitParts: { none: {} } },
    data: { ignored: false, monthId: null, section: null, columnId: null, ruleId: null, autoReason: null, entryId: null },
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

// ---------------------------------------------------------------------------
// Views for the Umsätze tab and the start page
// ---------------------------------------------------------------------------

export type ColumnOption = { id: string; name: string };

export type TransactionView = {
  id: string;
  /** Who was paid / who paid: the household's own name, else the bank's. */
  title: string;
  amount: number;
  currency: string;
  /** `YYYY-MM-DD`. */
  date: string;
  source: TransactionSource;
  ignored: boolean;
  /** What it is assigned to, for display ("Essen", "Einnahme" …). */
  assignedTo: string | null;
  /** Assigned automatically (rule, plan, merchant list, before the plan). */
  byRule: boolean;
  /** A transfer from or to an own savings account, recognized by its IBAN. */
  transfer: boolean;
  /** Split across categories: its parts, else null. */
  split: SplitPartView[] | null;
};

export type SplitPartView = {
  /** Signed, like the original. */
  amount: number;
  /** Null when the part's month or category is gone (it waits in the inbox). */
  target: SplitTarget | null;
  /** Category name, "Einnahme" or "Rücklage". */
  label: string;
};

export type InboxItem = TransactionView & {
  year: number;
  month: number;
  /** Columns of the booking month, or null when that month does not exist yet. */
  columns: ColumnOption[] | null;
  /** Suggested first button: the merchant's last column, or the most likely one. */
  suggestion: ManualChoice | null;
  /** Second button. */
  alternative: ManualChoice | null;
};

function dateToIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const NO_NAMES: MerchantNames = new Map();

export const VIEW_SELECT = {
  id: true,
  counterparty: true,
  purpose: true,
  bookingText: true,
  customTitle: true,
  amount: true,
  currency: true,
  bookingDate: true,
  source: true,
  ignored: true,
  section: true,
  ruleId: true,
  autoReason: true,
  column: { select: { name: true } },
  splitParts: {
    select: { amount: true, section: true, columnId: true, column: { select: { name: true } } },
    orderBy: { externalId: "asc" },
  },
} satisfies Prisma.TransactionSelect;

type ViewRow = Prisma.TransactionGetPayload<{ select: typeof VIEW_SELECT }>;

function partView(p: ViewRow["splitParts"][number], sections: SectionLabels): SplitPartView | null {
  if (p.section === "EXPENSE") {
    return p.columnId && p.column
      ? { amount: Number(p.amount), target: { kind: "column", columnId: p.columnId }, label: p.column.name }
      : null;
  }
  if (!p.section) return null;
  return { amount: Number(p.amount), target: { kind: "section", section: p.section }, label: sections[p.section].one };
}

export function toView(
  t: ViewRow,
  names: MerchantNames = NO_NAMES,
  sections: SectionLabels = STANDARD_SECTION_LABELS,
): TransactionView {
  if (t.splitParts.length > 0) {
    const split = t.splitParts.map(
      (p) => partView(p, sections) ?? { amount: Number(p.amount), target: null, label: "zu prüfen" },
    );
    return {
      id: t.id,
      title: t.customTitle ?? transactionTitle(t, names),
      amount: Number(t.amount),
      currency: t.currency,
      date: dateToIso(t.bookingDate),
      source: t.source,
      ignored: false,
      assignedTo: `Aufgeteilt: ${split.map((p) => p.label).join(", ")}`,
      byRule: false,
      transfer: false,
      split,
    };
  }
  const assignedTo = t.ignored
    ? "Ignoriert"
    : t.section === "EXPENSE"
      ? (t.column?.name ?? null)
      : t.section
        ? sections[t.section].one
        : null;
  return {
    id: t.id,
    title: t.customTitle ?? transactionTitle(t, names),
    amount: Number(t.amount),
    currency: t.currency,
    date: dateToIso(t.bookingDate),
    source: t.source,
    ignored: t.ignored,
    assignedTo,
    byRule: t.ruleId !== null || t.autoReason !== null,
    transfer: t.autoReason === AutoReason.TRANSFER,
    split: null,
  };
}

/** Inbox items, newest first, at most `limit`. */
export async function loadInbox(householdId: string, limit = 50): Promise<{ items: InboxItem[]; total: number }> {
  const [rows, total, history, names, sections] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, ...INBOX_WHERE },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      take: limit,
      select: VIEW_SELECT,
    }),
    countInbox(householdId),
    // Recent manual or rule assignments: which column did this merchant get?
    prisma.transaction.findMany({
      where: { householdId, ignored: false, section: Section.EXPENSE, columnId: { not: null } },
      orderBy: { updatedAt: "desc" },
      take: 300,
      select: { counterparty: true, purpose: true, amount: true, column: { select: { name: true } } },
    }),
    loadMerchantNames(householdId),
    loadSectionLabels(householdId),
  ]);

  const lastColumnByKey = new Map<string, string>();
  const amountsByColumn = new Map<string, number[]>();
  for (const h of history) {
    if (!h.column) continue;
    const key = merchantKey(h.counterparty, h.purpose);
    if (key && !lastColumnByKey.has(key)) lastColumnByKey.set(key, h.column.name);
    const name = h.column.name.trim().toLowerCase();
    amountsByColumn.set(name, [...(amountsByColumn.get(name) ?? []), Number(h.amount)]);
  }

  // The month each item counts for (month-end salary: the next month).
  const counting = await loadCountingMonth(prisma, householdId, rows.map((r) => r.bookingDate));
  const countsFor = new Map(rows.map((r) => [r.id, counting(r)]));
  const wanted = new Map<string, { year: number; month: number }>();
  for (const m of countsFor.values()) wanted.set(`${m.year}-${m.month}`, m);
  const months = wanted.size
    ? await prisma.month.findMany({
        where: { householdId, isTemplate: false, OR: Array.from(wanted.values()) },
        select: {
          year: true,
          month: true,
          columns: { select: { id: true, name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
        },
      })
    : [];
  const columnsByMonth = new Map(months.map((m) => [`${m.year}-${m.month}`, m.columns]));

  const items = rows.map((r): InboxItem => {
    const { year, month } = countsFor.get(r.id)!;
    const columns = columnsByMonth.get(`${year}-${month}`) ?? null;
    const view = toView(r, names, sections);
    const known = lastColumnByKey.get(merchantKey(r.counterparty, r.purpose) ?? "");
    const [suggestion, alternative] = suggest(
      view.amount,
      columns,
      known ?? closestColumnByAmount(view.amount, amountsByColumn) ?? undefined,
    );
    return { ...view, year, month, columns, suggestion, alternative };
  });
  return { items, total };
}

/**
 * The two buttons of an inbox card. Money in → income first. Money out →
 * the given column (the merchant's last one, or the one with similar
 * amounts), else the first column; the second button is the next column,
 * or "ignore" when there is only one.
 */
export function suggest(
  amount: number,
  columns: ColumnOption[] | null,
  preferredColumnName?: string,
): [ManualChoice | null, ManualChoice | null] {
  if (amount > 0) return [{ kind: "section", section: "INCOME" }, { kind: "ignore" }];
  if (!columns || columns.length === 0) return [null, { kind: "ignore" }];
  const last = preferredColumnName
    ? columns.find((c) => c.name.trim().toLowerCase() === preferredColumnName.trim().toLowerCase())
    : undefined;
  const first = last ?? columns[0];
  const second = columns.find((c) => c.id !== first.id);
  return [
    { kind: "column", columnId: first.id },
    second ? { kind: "column", columnId: second.id } : { kind: "ignore" },
  ];
}

/**
 * Transactions of one budget month that are done: assigned to the month, or
 * ignored and booked in it. Newest first.
 */
export async function loadMonthTransactions(
  householdId: string,
  year: number,
  month: number,
): Promise<TransactionView[]> {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  const [rows, names, sections] = await Promise.all([
    prisma.transaction.findMany({
    where: {
      householdId,
      OR: [
        { month: { year, month, isTemplate: false }, ignored: false, section: { not: null } },
        { ignored: true, bookingDate: { gte: start, lt: end } },
      ],
      NOT: INBOX_WHERE,
      // The bank half of a PayPal purchase: its PayPal row is listed instead.
      matchedToId: null,
      // Parts are listed inside their original.
      splitFromId: null,
      // Bookings of a savings account live under Sparen.
      AND: [NOT_OWN_ACCOUNT],
    },
    orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    take: 300,
    select: VIEW_SELECT,
    }),
    loadMerchantNames(householdId),
    loadSectionLabels(householdId),
  ]);
  return rows.map((r) => toView(r, names, sections));
}

/** The transactions of one month on a rule's detail page. */
export type RuleTransactionGroup = {
  year: number;
  month: number;
  /** Columns of that budget month (to move a row), null if it does not exist. */
  columns: ColumnOption[] | null;
  items: TransactionView[];
};

/**
 * What a rule assigned (`ruleId`, the same rows its count shows), grouped by
 * the month they count for (booking month when ignored), newest first.
 */
export async function loadRuleTransactions(householdId: string, ruleId: string): Promise<RuleTransactionGroup[]> {
  const [rows, names, sections] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, ruleId, matchedToId: null },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      take: 500,
      select: { ...VIEW_SELECT, month: { select: { year: true, month: true } } },
    }),
    loadMerchantNames(householdId),
    loadSectionLabels(householdId),
  ]);
  const groups = new Map<string, RuleTransactionGroup>();
  for (const r of rows) {
    // Template rows never carry transactions, so a month here has a year.
    const { year, month } =
      r.month?.year != null && r.month.month != null
        ? { year: r.month.year, month: r.month.month }
        : monthOfDate(r.bookingDate);
    const key = `${year}-${month}`;
    const group: RuleTransactionGroup = groups.get(key) ?? { year, month, columns: null, items: [] };
    group.items.push(toView(r, names, sections));
    groups.set(key, group);
  }
  const list = Array.from(groups.values()).sort((a, b) => b.year - a.year || b.month - a.month);
  if (list.length === 0) return list;
  const months = await prisma.month.findMany({
    where: { householdId, isTemplate: false, OR: list.map(({ year, month }) => ({ year, month })) },
    select: {
      year: true,
      month: true,
      columns: { select: { id: true, name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
    },
  });
  const columnsByKey = new Map(months.map((m) => [`${m.year}-${m.month}`, m.columns]));
  return list.map((g) => ({ ...g, columns: columnsByKey.get(`${g.year}-${g.month}`) ?? null }));
}

/** True once the household has any transaction (for empty states). */
export async function hasTransactions(householdId: string): Promise<boolean> {
  return (await prisma.transaction.count({ where: { householdId }, take: 1 })) > 0;
}
