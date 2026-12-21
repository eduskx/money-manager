// Automatic categorization of the inbox. Server only (Prisma).
//
// Order, from most to least certain:
//   1. the household's rules (learned from manual assignments, run first
//      by categorizeInbox in transactions.ts),
//   2. the plan of the booking month (entry label or amount),
//   3. the built-in list of well-known merchants,
// and bookings before the first budget month are marked as reviewed
// (ignored), because no month exists to put them in.
//
// Only inbox rows are touched, never a decision someone made by hand. Steps
// 2 and 3 learn no rule: one wrong guess must not repeat every month. Rows
// nothing is sure about stay in the inbox. Safe to run any number of times
// (after every sync, import and month import).

import { AutoReason, Prisma, type PrismaClient } from "@prisma/client";

import { columnForMerchant } from "@/lib/merchant-categories";
import { matchPlan, planStart, type PlanEntry } from "@/lib/auto-categorize";
import { merchantKey, resolveTarget, type Assignment } from "@/lib/transaction-rules";
import { INBOX_WHERE } from "@/lib/transaction-inbox";
import { loadCountingMonth } from "@/lib/entry-links";
import { laterDate, monthStartDate } from "@/lib/budget-start";
import { countsIn } from "@/lib/recurrence";
import { loadBudgetStart } from "@/lib/budget-start-db";

type Db = PrismaClient | Prisma.TransactionClient;

export type AutoCategorizeSummary = {
  byPlan: number;
  byMerchantList: number;
  beforePlan: number;
};

type Update = { assignment: Assignment; monthId: string | null; reason: AutoReason };

/**
 * Sends merchant-list guesses back to the inbox when the list no longer
 * names their column (a merchant left the list, a column was renamed), so
 * autoCategorize decides them again. Only automatic guesses move.
 */
export async function revokeStaleMerchantGuesses(db: Db, householdId: string): Promise<number> {
  const guesses = await db.transaction.findMany({
    where: { householdId, autoReason: AutoReason.MERCHANT_LIST, ruleId: null },
    select: {
      id: true,
      counterparty: true,
      purpose: true,
      columnId: true,
      month: { select: { columns: { select: { id: true, name: true } } } },
    },
  });
  const stale = guesses
    .filter((t) => {
      const column = t.month ? columnForMerchant(merchantKey(t.counterparty, t.purpose), t.month.columns) : null;
      return column?.id !== t.columnId;
    })
    .map((t) => t.id);
  if (stale.length === 0) return 0;
  const res = await db.transaction.updateMany({
    where: { id: { in: stale }, householdId, autoReason: AutoReason.MERCHANT_LIST, ruleId: null },
    data: { ignored: false, monthId: null, section: null, columnId: null, entryId: null, autoReason: null },
  });
  return res.count;
}

/** Steps 2 and 3 plus "before the plan"; the caller runs the rules first (categorizeInbox). */
export async function autoCategorize(db: Db, householdId: string): Promise<AutoCategorizeSummary> {
  const [rows, months] = await Promise.all([
    db.transaction.findMany({
      where: { householdId, ...INBOX_WHERE },
      select: { id: true, counterparty: true, purpose: true, amount: true, currency: true, bookingDate: true, counterpartyIban: true },
    }),
    db.month.findMany({
      where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
      select: {
        id: true,
        year: true,
        month: true,
        columns: { select: { id: true, name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
        entries: {
          select: {
            label: true,
            amount: true,
            section: true,
            repeatMonths: true,
            dueMonth: true,
            installmentCount: true,
            installmentFromYear: true,
            installmentFromMonth: true,
            matchKey: true,
            column: { select: { name: true } },
          },
        },
      },
    }),
  ]);
  const summary: AutoCategorizeSummary = { byPlan: 0, byMerchantList: 0, beforePlan: 0 };
  if (rows.length === 0 || months.length === 0) return summary;

  // A booking counts for its calendar month, month-end salary for the next
  // month that plans it (salary-month.ts).
  const countsFor = await loadCountingMonth(db, householdId, rows.map((t) => t.bookingDate));
  const budgetStart = await loadBudgetStart(db, householdId);
  const start = laterDate(
    planStart(months.map((m) => ({ year: m.year!, month: m.month! }))),
    budgetStart ? monthStartDate(budgetStart) : null,
  );
  const monthByKey = new Map(
    months.map((m) => [
      `${m.year}-${m.month}`,
      {
        id: m.id,
        columns: m.columns,
        // A fixed cost not due this month is no plan for its bookings.
        plan: m.entries.filter((e) => e.section !== "EXPENSE" || countsIn(e, { year: m.year!, month: m.month! })).map(
          (e): PlanEntry => ({
            label: e.label,
            amount: Number(e.amount),
            section: e.section,
            columnName: e.column?.name ?? null,
            matchKey: e.matchKey,
          }),
        ),
      },
    ]),
  );

  const updates = new Map<string, Update>();
  for (const t of rows) {
    const amount = Number(t.amount);
    const counts = countsFor(t);
    if (start && Date.UTC(counts.year, counts.month - 1, 1) < start.getTime()) {
      updates.set(t.id, { assignment: { ignored: true }, monthId: null, reason: AutoReason.BEFORE_PLAN });
      continue;
    }
    const month = monthByKey.get(`${counts.year}-${counts.month}`);
    if (!month) continue; // month not created yet: stays until it is

    // Amounts in another currency say nothing about the euro plan.
    const planTarget =
      t.currency === "EUR"
        ? matchPlan(
            { counterparty: t.counterparty, purpose: t.purpose, amount, key: merchantKey(t.counterparty, t.purpose) },
            month.plan,
          )
        : null;
    const fromPlan = planTarget ? resolveTarget(planTarget, month.columns) : null;
    if (fromPlan) {
      updates.set(t.id, { assignment: fromPlan, monthId: month.id, reason: AutoReason.PLAN });
      continue;
    }
    if (amount < 0) {
      const column = columnForMerchant(merchantKey(t.counterparty, t.purpose), month.columns);
      if (column) {
        updates.set(t.id, {
          assignment: { ignored: false, section: "EXPENSE", columnId: column.id },
          monthId: month.id,
          reason: AutoReason.MERCHANT_LIST,
        });
      }
    }
  }

  // Group identical updates: a first sync of 750 rows costs a few queries.
  const groups = new Map<string, { data: Prisma.TransactionUncheckedUpdateManyInput; ids: string[]; reason: AutoReason }>();
  for (const [id, u] of updates) {
    const data: Prisma.TransactionUncheckedUpdateManyInput = u.assignment.ignored
      ? { ignored: true, monthId: null, section: null, columnId: null, ruleId: null, autoReason: u.reason }
      : {
          ignored: false,
          monthId: u.monthId,
          section: u.assignment.section,
          columnId: u.assignment.columnId,
          ruleId: null,
          autoReason: u.reason,
        };
    const key = JSON.stringify(data);
    const group = groups.get(key) ?? { data, ids: [], reason: u.reason };
    group.ids.push(id);
    groups.set(key, group);
  }

  for (const { data, ids, reason } of groups.values()) {
    const res = await db.transaction.updateMany({
      // Re-check the inbox condition: nobody assigned it in the meantime.
      where: { id: { in: ids }, householdId, ...INBOX_WHERE },
      data,
    });
    if (reason === AutoReason.PLAN) summary.byPlan += res.count;
    else if (reason === AutoReason.MERCHANT_LIST) summary.byMerchantList += res.count;
    else summary.beforePlan += res.count;
  }
  return summary;
}

/** Everything autoCategorize took out of the inbox. */
export function autoCategorizedCount(s: AutoCategorizeSummary): number {
  return s.byPlan + s.byMerchantList + s.beforePlan;
}
