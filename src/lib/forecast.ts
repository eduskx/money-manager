// What really stays free in a month, and which plan items are still to pay.
// Client-safe: no Prisma.
//
// "Frei" used to be the plan rest. With bank data it is honest: money that
// came in (or is still expected) minus what was spent and what the plan
// still has to pay. Per column the larger of plan and actual counts: an
// overrun stays an overrun, an unspent budget is still to be spent.

import { entryStatus, openAmount, type EntryStatus, type YearMonth } from "@/lib/entry-match";

export type ForecastInput = {
  /** Carry from the previous month (already part of the chain). */
  carry: number;
  /** Planned income without the carry. */
  planIncome: number;
  actualIncome: number;
  /**
   * `expected` = what the column will cost this month, for Richtwerte
   * (spent so far + the Richtwert for the days left, `expectedSpend`).
   * Without it the larger of plan and actual counts.
   */
  columns: readonly { plan: number; actual: number; expected?: number }[];
  planRuecklagen: number;
  actualRuecklagen: number;
};

export type Forecast = {
  /** Carry + income that really came in. */
  received: number;
  /** Carry + the larger of planned and received income. */
  expectedIncome: number;
  /** Actual spending in the columns. */
  spent: number;
  /** What the plan still has to pay: columns and Rücklagen not reached yet. */
  open: number;
  /** Spent + open + Rücklagen: everything that leaves this month. */
  committed: number;
  /** expectedIncome − committed. Negative = over plan. */
  free: number;
};

const round = (n: number) => Math.round(n * 100) / 100;

export function monthForecast(input: ForecastInput): Forecast {
  const expectedIncome = input.carry + Math.max(input.planIncome, input.actualIncome);
  const spent = input.columns.reduce((sum, c) => sum + c.actual, 0);
  const cost = (c: ForecastInput["columns"][number]) =>
    c.expected !== undefined ? Math.max(c.expected, c.actual) : Math.max(c.plan, c.actual);
  const openColumns = input.columns.reduce((sum, c) => sum + cost(c) - c.actual, 0);
  const openRuecklagen = Math.max(input.planRuecklagen - input.actualRuecklagen, 0);
  const committed =
    input.columns.reduce((sum, c) => sum + cost(c), 0) +
    Math.max(input.planRuecklagen, input.actualRuecklagen);
  return {
    received: round(input.carry + input.actualIncome),
    expectedIncome: round(expectedIncome),
    spent: round(spent),
    open: round(openColumns + openRuecklagen),
    committed: round(committed),
    free: round(expectedIncome - committed),
  };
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
