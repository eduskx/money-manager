/**
 * How often a fixed cost is due (pure, client-safe).
 *
 * An entry is due every `repeatMonths` months (null or 1 = every month), in
 * the calendar months that are a multiple of that interval away from
 * `dueMonth`. Example: repeatMonths 3, dueMonth 2 = Feb, May, Aug, Nov.
 */

import {
  firstInstallment,
  installmentCountsIn,
  isInstallment,
  isPaidOff,
  monthsBetween,
  type Installment,
  type YearMonth,
} from "@/lib/installments";

export const REPEAT_OPTIONS = [1, 3, 6, 12] as const;
export type RepeatMonths = (typeof REPEAT_OPTIONS)[number];

export type Recurrence = {
  repeatMonths: number | null;
  dueMonth: number | null;
};

export function isRepeatMonths(value: unknown): value is RepeatMonths {
  return REPEAT_OPTIONS.includes(value as RepeatMonths);
}

/** Every month (no interval or no anchor month set). */
export function isMonthly(r: Recurrence): boolean {
  return r.repeatMonths === null || r.repeatMonths <= 1 || r.dueMonth === null;
}

/** Whether the item is due in calendar month `month` (1..12). */
export function isDueIn(r: Recurrence, month: number): boolean {
  if (isMonthly(r)) return true;
  const every = r.repeatMonths as number;
  return ((((month - (r.dueMonth as number)) % every) + every) % every) === 0;
}

/**
 * The next due month on or after (year, month), as { year, month }.
 * Monthly items are due right away.
 */
export function nextDue(r: Recurrence, year: number, month: number): { year: number; month: number } {
  for (let step = 0; step < 12; step++) {
    const index = year * 12 + (month - 1) + step;
    const m = (index % 12) + 1;
    if (isDueIn(r, m)) return { year: Math.floor(index / 12), month: m };
  }
  return { year, month };
}

/** The months (1..12) the item is due in, ascending. */
export function dueMonths(r: Recurrence): number[] {
  return Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => isDueIn(r, m));
}

/** Clean input from a form: unknown interval → monthly, month clamped to 1..12. */
export function normalizeRecurrence(repeatMonths: unknown, dueMonth: unknown): Recurrence {
  const every = Number(repeatMonths);
  if (!isRepeatMonths(every) || every === 1) return { repeatMonths: null, dueMonth: null };
  const m = Math.trunc(Number(dueMonth));
  if (!Number.isFinite(m) || m < 1 || m > 12) return { repeatMonths: null, dueMonth: null };
  return { repeatMonths: every, dueMonth: m };
}

/**
 * Whether an entry counts in (year, month). Fixed costs due every 3, 6 or
 * 12 months count only in their due months, 0 otherwise (Edu's pick A,
 * 2026-12-19); installments only from their first to their last month (P7).
 */
export function countsIn(r: Recurrence & Partial<Installment>, at: YearMonth): boolean {
  return isDueIn(r, at.month) && installmentCountsIn(r, at);
}

/**
 * Whether an entry counts in the Monatsgrundlage: monthly ones, and
 * installments that run now or start next month, until the last one (Edu,
 * 2026-12-23). `running` = the current month.
 */
export function countsInBasis(r: Recurrence & Partial<Installment>, running: YearMonth): boolean {
  if (!isInstallment(r)) return isMonthly(r);
  return !isPaidOff(r, running) && monthsBetween(running, firstInstallment(r)) <= 1;
}

/** UI words for the interval (Wie oft?). */
export const REPEAT_LABEL: Record<RepeatMonths, string> = {
  1: "Monatlich",
  3: "Alle 3 Monate",
  6: "Alle 6 Monate",
  12: "Jährlich",
};

/** The small badge next to a non-monthly item: "jährlich", "alle 3 Monate". */
export function repeatBadge(r: Recurrence): string | null {
  if (isMonthly(r) || !isRepeatMonths(r.repeatMonths)) return null;
  return REPEAT_LABEL[r.repeatMonths].replace(/^./, (c) => c.toLowerCase());
}

export const SHORT_MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"] as const;
export const LONG_MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
] as const;

/**
 * The line under an item that is not due in (year, month): "nächste: März",
 * across the year end "nächste: März 2028" only when it is more than a year
 * away (never, with intervals up to 12 months). null = due / monthly.
 */
export function nextDueText(r: Recurrence, year: number | null, month: number | null): string | null {
  if (isMonthly(r)) return null;
  if (year === null || month === null) {
    return `fällig im ${dueMonths(r).map((m) => SHORT_MONTHS[m - 1]).join(", ")}`;
  }
  if (isDueIn(r, month)) return null;
  return `nächste: ${LONG_MONTHS[nextDue(r, year, month).month - 1]}`;
}
