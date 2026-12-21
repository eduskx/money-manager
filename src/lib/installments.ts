/**
 * Installments (Raten) of a fixed-amount entry (pure, client-safe).
 *
 * An installment entry is paid `installmentCount` times, once a month,
 * starting with the calendar month `installmentFromYear/-Month`. It counts
 * only inside that range ("Rate 2 von 6") and 0 before and after it; a new
 * month after the last installment no longer copies it (P7, 2026-12-21).
 * The number is counted by month, not by bank payments.
 */

import { LONG_MONTHS, SHORT_MONTHS } from "@/lib/recurrence";

export type Installment = {
  installmentCount: number | null;
  installmentFromYear: number | null;
  installmentFromMonth: number | null;
};

export type YearMonth = { year: number; month: number };

/** 2..120 installments (ten years is plenty, more is a typo). */
export const MIN_INSTALLMENTS = 2;
export const MAX_INSTALLMENTS = 120;

export const NO_INSTALLMENT: Installment = {
  installmentCount: null,
  installmentFromYear: null,
  installmentFromMonth: null,
};

type Complete = { installmentCount: number; installmentFromYear: number; installmentFromMonth: number };

export function isInstallment(i: Partial<Installment>): i is Complete {
  return (
    typeof i.installmentCount === "number" &&
    typeof i.installmentFromYear === "number" &&
    typeof i.installmentFromMonth === "number"
  );
}

function index({ year, month }: YearMonth): number {
  return year * 12 + (month - 1);
}

function fromIndex(i: number): YearMonth {
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
}

/** The month of the first installment. */
export function firstInstallment(i: Complete): YearMonth {
  return { year: i.installmentFromYear, month: i.installmentFromMonth };
}

/** The month of the last installment. */
export function lastInstallment(i: Complete): YearMonth {
  return fromIndex(index(firstInstallment(i)) + i.installmentCount - 1);
}

/**
 * Which installment (1..count) falls into (year, month); null before the
 * first and after the last one, and for entries that are no installment.
 */
export function installmentNumber(i: Partial<Installment>, at: YearMonth): number | null {
  if (!isInstallment(i)) return null;
  const k = index(at) - index(firstInstallment(i)) + 1;
  return k >= 1 && k <= i.installmentCount ? k : null;
}

/**
 * Whether the entry counts in (year, month). Entries that are no
 * installment always do; installments only inside their range.
 */
export function installmentCountsIn(i: Partial<Installment>, at: YearMonth): boolean {
  return !isInstallment(i) || installmentNumber(i, at) !== null;
}

/** Whether a month after the last installment (where a copy is pointless). */
export function isPaidOff(i: Partial<Installment>, at: YearMonth): boolean {
  return isInstallment(i) && index(at) > index(lastInstallment(i));
}

/**
 * Money still to pay from (year, month) on, this month's installment
 * included: before the start all of it, after the end 0.
 */
export function remainingAmount(i: Partial<Installment>, amount: number, at: YearMonth): number {
  if (!isInstallment(i)) return 0;
  const k = index(at) - index(firstInstallment(i)) + 1;
  const left = Math.min(i.installmentCount, Math.max(0, i.installmentCount - k + 1));
  return Math.round(left * amount * 100) / 100;
}

/** "Rate 2 von 6"; null outside the range or for other entries. */
export function installmentLabel(i: Partial<Installment>, at: YearMonth): string | null {
  const k = installmentNumber(i, at);
  return k === null || !isInstallment(i) ? null : `Rate ${k} von ${i.installmentCount}`;
}

function short({ year, month }: YearMonth): string {
  return `${SHORT_MONTHS[month - 1]} ${year}`;
}

/** "Dez 2026 bis Mai 2027" */
export function installmentSpan(i: Complete): string {
  return `${short(firstInstallment(i))} bis ${short(lastInstallment(i))}`;
}

/**
 * The status line of an installment that does not count in (year, month):
 * "erste Rate im Januar" before, "abbezahlt im Mai 2027" after.
 */
export function installmentOffText(i: Partial<Installment>, at: YearMonth): string | null {
  if (!isInstallment(i) || installmentNumber(i, at) !== null) return null;
  if (isPaidOff(i, at)) {
    const last = lastInstallment(i);
    return `abbezahlt im ${LONG_MONTHS[last.month - 1]} ${last.year}`;
  }
  const first = firstInstallment(i);
  return first.year === at.year
    ? `erste Rate im ${LONG_MONTHS[first.month - 1]}`
    : `erste Rate im ${LONG_MONTHS[first.month - 1]} ${first.year}`;
}

/**
 * Clean input from a form. A count outside 2..120 or a missing/invalid
 * first month means "no installment".
 */
export function normalizeInstallment(count: unknown, fromYear: unknown, fromMonth: unknown): Installment {
  const n = Math.trunc(Number(count));
  const y = Math.trunc(Number(fromYear));
  const m = Math.trunc(Number(fromMonth));
  if (
    !Number.isFinite(n) || n < MIN_INSTALLMENTS || n > MAX_INSTALLMENTS ||
    !Number.isFinite(y) || y < 2000 || y > 2200 ||
    !Number.isFinite(m) || m < 1 || m > 12
  ) {
    return NO_INSTALLMENT;
  }
  return { installmentCount: n, installmentFromYear: y, installmentFromMonth: m };
}

export type InstallmentItem = {
  id: string;
  label: string;
  amount: number;
  columnName: string;
  /** This month's installment (1..count). */
  number: number;
  count: number;
  /** Money still to pay, this month's installment included. */
  remaining: number;
  /** "Mai 2027" */
  lastLabel: string;
};

export type InstallmentOverview = {
  items: InstallmentItem[];
  /** What the running installments cost this month. */
  monthTotal: number;
  remainingTotal: number;
};

type OverviewColumn = {
  name: string;
  entries: ({ id: string; label: string; amount: number } & Partial<Installment>)[];
};

/**
 * The installments running in (year, month), for the Monat tab's row and
 * sheet (P7, Edu: A + the overview row of C). Longest still to go first.
 */
export function installmentOverview(columns: OverviewColumn[], at: YearMonth): InstallmentOverview {
  const items: InstallmentItem[] = [];
  for (const column of columns) {
    for (const e of column.entries) {
      const number = installmentNumber(e, at);
      if (number === null || !isInstallment(e)) continue;
      const last = lastInstallment(e);
      items.push({
        id: e.id,
        label: e.label,
        amount: e.amount,
        columnName: column.name,
        number,
        count: e.installmentCount,
        remaining: remainingAmount(e, e.amount, at),
        lastLabel: `${LONG_MONTHS[last.month - 1]} ${last.year}`,
      });
    }
  }
  items.sort((a, b) => b.count - b.number - (a.count - a.number) || a.label.localeCompare(b.label, "de"));
  const sum = (f: (i: InstallmentItem) => number) => Math.round(items.reduce((s, i) => s + f(i), 0) * 100) / 100;
  return { items, monthTotal: sum((i) => i.amount), remainingTotal: sum((i) => i.remaining) };
}
