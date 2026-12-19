// What is left of a month: ONE number for Start and Budget (Edu,
// 2026-12-19). Client-safe: no Prisma.
//
// Income that counts (plan before the money arrives, then what came in)
// minus, per category, the larger of plan and actual, minus the larger of
// planned and transferred Rücklagen. No projection: a Richtwert of 400 €
// takes 400 € until more than that was spent. Before any booking this is
// the plan rest; overruns and extra income move it.

import { entryStatus, openAmount, type EntryStatus, type YearMonth } from "@/lib/entry-match";

/** An income entry as far as counting it needs: planned amount and linked money. */
export type IncomeEntry = { amount: number; paid: number };

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Income that counts in a real month (Edu, 2026-12-19): planned income is the
 * base of the month and counts before the money arrives. Per entry the larger
 * of plan and actual counts, so a side income that came in early never hides
 * a salary still missing. Money in without a plan entry counts as it is.
 *
 * `actualIncome` = all assigned money in (linked or not). Adding the open
 * amount of each entry gives Σ max(plan, paid) + unlinked income.
 */
export function countedIncome(
  entries: readonly IncomeEntry[],
  actualIncome: number,
): { counted: number; missing: number } {
  const missing = entries.reduce((sum, e) => sum + openAmount(e, e.paid), 0);
  return { counted: round(actualIncome + missing), missing: round(missing) };
}

export type MoneyLeftInput = {
  /** Carry from the previous month (already part of the chain). */
  carry: number;
  incomeEntries: readonly IncomeEntry[];
  /** All assigned money in this month. */
  actualIncome: number;
  columns: readonly { plan: number; actual: number }[];
  planRuecklagen: number;
  actualRuecklagen: number;
};

export type MoneyLeft = {
  /** Carry + income that counts (`countedIncome`). */
  income: number;
  /** Σ max(plan, actual) of the categories. */
  expenses: number;
  /** max(plan, actual) of the Rücklagen. */
  ruecklagen: number;
  /** income − expenses − Rücklagen. Negative = more out than in. */
  free: number;
};

export function moneyLeft(input: MoneyLeftInput): MoneyLeft {
  const income = round(input.carry + countedIncome(input.incomeEntries, input.actualIncome).counted);
  const expenses = round(input.columns.reduce((sum, c) => sum + Math.max(c.plan, c.actual), 0));
  const ruecklagen = round(Math.max(input.planRuecklagen, input.actualRuecklagen));
  return { income, expenses, ruecklagen, free: round(income - expenses - ruecklagen) };
}

export type DueItem = {
  id: string;
  label: string;
  open: number;
  dueDay: number;
  status: Extract<EntryStatus, "open" | "partial" | "overdue">;
};

/**
 * Plan items with a due day that are not paid yet, overdue first, then by
 * due day. Income is left out: "fällig" is about money going out.
 */
export function dueItems(
  entries: readonly { id: string; label: string; amount: number; dueDay: number | null; paid: number; section: string }[],
  month: YearMonth,
  today: Date,
): DueItem[] {
  const items: DueItem[] = [];
  for (const e of entries) {
    if (e.section === "INCOME" || e.dueDay === null) continue;
    const status = entryStatus(e, e.paid, month, today);
    if (status === "paid") continue;
    items.push({ id: e.id, label: e.label, open: openAmount(e, e.paid), dueDay: e.dueDay, status });
  }
  return items.sort(
    (a, b) => Number(b.status === "overdue") - Number(a.status === "overdue") || a.dueDay - b.dueDay,
  );
}
