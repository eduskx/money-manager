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

/** Months from `from` to `to`: 0 for the same one, negative when `to` is earlier. */
export function monthsBetween(from: YearMonth, to: YearMonth): number {
  return index(to) - index(from);
}

/** The month `by` months later (or earlier). */
export function addMonths(m: YearMonth, by: number): YearMonth {
  return fromIndex(index(m) + by);
}

/** "Mai 2027" */
export function longMonth({ year, month }: YearMonth): string {
  return `${LONG_MONTHS[month - 1]} ${year}`;
}

/** Pill of an installment in the Monatsgrundlage: "Rate · noch bis Feb 2027", "Rate · ab Mär 2027". */
export function installmentBasisLabel(i: Partial<Installment>, running: YearMonth): string | null {
  if (!isInstallment(i)) return null;
  const first = firstInstallment(i);
  return monthsBetween(running, first) > 0 ? `Rate · ab ${short(first)}` : `Rate · noch bis ${short(lastInstallment(i))}`;
}

/** A Rate of the household as stored (InstallmentPlan). */
export type InstallmentPlanData = {
  id: string;
  label: string;
  amount: number;
  count: number;
  first: YearMonth;
};

export type InstallmentState = "upcoming" | "running" | "done";

export type InstallmentItem = InstallmentPlanData & {
  state: InstallmentState;
  /** This month's installment (1..count), null before the first and after the last. */
  number: number | null;
  /** This month's installment is paid. */
  paid: boolean;
  /** Installments that lie behind, this month's only once it is paid. */
  done: number;
  /** Money still to pay. */
  remaining: number;
  last: YearMonth;
};

/** Where a Rate stands in the month `at`. Counted by month, not by bank payment. */
export function installmentItem(plan: InstallmentPlanData, at: YearMonth, paid: boolean): InstallmentItem {
  const i = asInstallment(plan);
  const number = installmentNumber(i, at);
  const done = Math.min(plan.count, Math.max(0, monthsBetween(plan.first, at) + (number !== null && paid ? 1 : 0)));
  return {
    ...plan,
    state: number !== null ? "running" : isPaidOff(i, at) ? "done" : "upcoming",
    number,
    paid: number !== null && paid,
    done,
    remaining: Math.round((plan.count - done) * plan.amount * 100) / 100,
    last: lastInstallment(i),
  };
}

function asInstallment({ count, first }: InstallmentPlanData): Complete {
  return { installmentCount: count, installmentFromYear: first.year, installmentFromMonth: first.month };
}

export type InstallmentOverview = {
  running: number;
  /** Not begun yet. */
  upcoming: number;
  /** What the running installments cost this month. */
  monthTotal: number;
  /** Still open over all running and coming ones. */
  remainingTotal: number;
};

const roundedSum = (values: number[]) => Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100;

/** The numbers above the list and on the Raten row. */
export function installmentOverview(items: InstallmentItem[]): InstallmentOverview {
  const running = items.filter((i) => i.state === "running");
  return {
    running: running.length,
    upcoming: items.filter((i) => i.state === "upcoming").length,
    monthTotal: roundedSum(running.map((i) => i.amount)),
    remainingTotal: roundedSum(items.map((i) => i.remaining)),
  };
}

type PlannedInstallment = { id: string; label: string; amount: number; paid: number } & Partial<Installment>;

type EntryColumn = {
  entries: PlannedInstallment[];
  /** Holds the ones not begun yet. */
  notDue: PlannedInstallment[];
};

/** What the installments among these entries cost together. */
export function installmentSum(entries: (Partial<Installment> & { amount: number })[]): number {
  return roundedSum(entries.filter(isInstallment).map((e) => e.amount));
}

/** The overview from the entries of one month's plan (the Raten row of the Monat tab). */
export function overviewOfEntries(columns: EntryColumn[], at: YearMonth): InstallmentOverview {
  return installmentOverview(
    columns.flatMap((c) =>
      [...c.entries, ...c.notDue].flatMap((e) =>
        isInstallment(e)
          ? installmentItem(
              { id: e.id, label: e.label, amount: e.amount, count: e.installmentCount, first: firstInstallment(e) },
              at,
              e.paid >= e.amount,
            )
          : [],
      ),
    ),
  );
}

/**
 * The same for the Monatsgrundlage: a Rate that starts next month counts
 * there already (`countsInBasis`), so it is part of the monthly sum.
 */
export function basisOverview(columns: EntryColumn[], at: YearMonth): InstallmentOverview {
  const counted = columns.flatMap((c) => c.entries).filter(isInstallment);
  return { ...overviewOfEntries(columns, at), running: counted.length, monthTotal: installmentSum(counted) };
}

/** Coming ones first, then running (longest to go on top), paid off last (newest first). */
export function sortInstallments(items: InstallmentItem[]): InstallmentItem[] {
  const rank = { upcoming: 0, running: 1, done: 2 };
  return [...items].sort(
    (a, b) =>
      rank[a.state] - rank[b.state] ||
      monthsBetween(a.last, b.last) ||
      a.label.localeCompare(b.label, "de"),
  );
}

/** What all installments cost in `at` and the months after, until the first month without any (at most `max`). */
export function installmentLoad(plans: InstallmentPlanData[], at: YearMonth, max = 7): (YearMonth & { total: number })[] {
  const end = Math.max(-1, ...plans.map((p) => monthsBetween(at, lastInstallment(asInstallment(p)))));
  return Array.from({ length: Math.min(max, end + 2) }, (_, i) => {
    const month = addMonths(at, i);
    const due = plans.filter((p) => installmentNumber(asInstallment(p), month) !== null);
    return { ...month, total: roundedSum(due.map((p) => p.amount)) };
  });
}

/** The count that ends the Rate this month ("Schon abbezahlt"), null when it ends anyway or has not begun. */
export function payOffCount(plan: InstallmentPlanData, running: YearMonth): number | null {
  const count = monthsBetween(plan.first, running) + 1;
  return count >= 1 && count < plan.count ? count : null;
}

/** The first month of a Rate whose `number`th installment falls into `at`. */
export const firstMonthOf = (at: YearMonth, number: number) => addMonths(at, 1 - number);
