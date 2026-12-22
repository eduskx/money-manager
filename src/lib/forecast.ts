// What is left of a month: ONE number for Start and Budget (Edu,
// 2026-12-19). Client-safe: no Prisma.
//
// Income that counts (plan before the money arrives, then what came in)
// minus, per category, the larger of plan and actual, minus the larger of
// planned and transferred Rücklagen. No projection: a Richtwert of 400 €
// takes 400 € until more than that was spent. Before any booking this is
// the plan rest; overruns and extra income move it. Exception: a weekly
// Richtwert in the running month keeps every coming week set aside
// (`reserved`, week-plan.ts; Edu, 2026-12-22).

import { entryStatus, openAmount, type EntryStatus, type YearMonth } from "@/lib/entry-match";

/**
 * An income entry as far as counting it needs: planned amount, what counts as
 * paid (`paid`, a tick by hand makes it the full amount) and the money really
 * linked to it (`linked`, defaults to `paid`).
 */
export type IncomeEntry = { amount: number; paid: number; linked?: number };

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Income that counts in a real month (Edu, 2026-12-19): planned income is the
 * base of the month and counts before the money arrives. Per entry the larger
 * of plan and actual counts, so a side income that came in early never hides
 * a salary still missing. Money in without a plan entry counts as it is.
 *
 * `actualIncome` = all assigned money in (linked or not). Adding the part of
 * each entry no booking covers gives Σ max(plan, linked) + unlinked income.
 *
 * A tick by hand only says the money is there (no "noch nicht da"), it never
 * lowers the income: the ticked entry still counts with max(plan, linked),
 * even when no booking is linked to it (Edu, 2026-12-19).
 *
 * A negative entry is a correction typed by hand (e.g. "Vormonat −74,98"):
 * no booking ever pays it, so it always counts with its plan amount. Taking
 * max(plan, linked) would turn it into 0 and inflate the income.
 */
export function countedIncome(
  entries: readonly IncomeEntry[],
  actualIncome: number,
): { counted: number; missing: number } {
  const uncovered = entries.reduce(
    (sum, e) => sum + (e.amount < 0 ? e.amount : openAmount(e, e.linked ?? e.paid)),
    0,
  );
  const missing = entries.reduce((sum, e) => sum + openAmount(e, e.paid), 0);
  return { counted: round(actualIncome + uncovered), missing: round(missing) };
}

/** Plan and actual of a category, as far as "what is left" needs them. */
export type ColumnMoney = {
  plan: number;
  actual: number;
  /** Weekly Richtwert, running month: what the weeks still ahead need. */
  reserved?: number;
};

/** What of a category still goes out this month. */
export function openOfColumn(c: ColumnMoney): number {
  return c.reserved ?? Math.max(0, round(c.plan - c.actual));
}

/** What a category takes from the month in all: spent plus still open. */
export function takenByColumn(c: ColumnMoney): number {
  return c.reserved !== undefined ? round(c.actual + c.reserved) : Math.max(c.plan, c.actual);
}

export type MoneyLeftInput = {
  /** Carry from the previous month (already part of the chain). */
  carry: number;
  incomeEntries: readonly IncomeEntry[];
  /** All assigned money in this month. */
  actualIncome: number;
  columns: readonly ColumnMoney[];
  planRuecklagen: number;
  actualRuecklagen: number;
};

export type MoneyLeft = {
  /** Carry + income that counts (`countedIncome`). */
  income: number;
  /** Σ max(plan, actual) of the categories (`takenByColumn`). */
  expenses: number;
  /** max(plan, actual) of the Rücklagen. */
  ruecklagen: number;
  /** income − expenses − Rücklagen. Negative = more out than in. */
  free: number;
};

export function moneyLeft(input: MoneyLeftInput): MoneyLeft {
  const income = round(input.carry + countedIncome(input.incomeEntries, input.actualIncome).counted);
  const expenses = round(input.columns.reduce((sum, c) => sum + takenByColumn(c), 0));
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

/**
 * Days at the end of a month in which money for an income entry counts as
 * next month's (salary on the 30th pays January, Edu 2026-12-19).
 */
export const NEXT_MONTH_INCOME_DAYS = 7;

/** Is a booking of `day` in the last NEXT_MONTH_INCOME_DAYS days of the month? */
export function isMonthEndDay(day: number, daysInMonth: number): boolean {
  return day > daysInMonth - NEXT_MONTH_INCOME_DAYS;
}

export type BalanceLeftInput = {
  /** Booked balance of the household's budget bank accounts, right now. */
  balance: number;
  /** Planned income that arrived at the end of the month: next month's money. */
  held: number;
  columns: readonly ColumnMoney[];
  planRuecklagen: number;
  actualRuecklagen: number;
};

export type BalanceLeft = {
  balance: number;
  held: number;
  /** What still goes out this month: per category plan − actual (never below 0) or its reserved weeks, then the Rücklagen. */
  open: number;
  /** balance − held − open. Negative = the account will not cover the month. */
  free: number;
};

/**
 * What is left of the RUNNING month with bank data (Edu's pick, 2026-12-19):
 * the real account balance minus what the plan still expects to go out.
 * Needs no carry, start point or opening balance, and income counts only
 * once it is on the account. Overruns are already in the balance, so a
 * category over its plan adds nothing more.
 */
export function balanceLeft(input: BalanceLeftInput): BalanceLeft {
  const openColumns = input.columns.reduce((sum, c) => sum + openOfColumn(c), 0);
  const openReserves = Math.max(0, input.planRuecklagen - input.actualRuecklagen);
  const open = round(openColumns + openReserves);
  return {
    balance: round(input.balance),
    held: round(input.held),
    open,
    free: round(input.balance - input.held - open),
  };
}
