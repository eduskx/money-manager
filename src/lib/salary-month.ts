// Which month a booking counts for. Client-safe: no Prisma.
//
// Every booking counts for the calendar month it is dated in, with ONE
// exception (Edu, 2026-12-19, replaces the strict rule of 2026-12-18 for
// income): money in during the last days of a month that the NEXT month
// plans as income, or whose sender is known to pay the next month
// (income-sender.ts, 2026-12-28), counts for the next month. The salary of 30.11. pays
// December's life, so it is December's income, everywhere (Budget, carry,
// Start). The database side is loadCountingMonth in entry-links.ts.

import { describes, nextMonth, type EntryCandidate, type TxFacts, type YearMonth } from "@/lib/entry-match";
import { isMonthEndDay } from "@/lib/forecast";

/** Income amounts vary a little (salary): ±10 % of the planned income. */
const INCOME_TOLERANCE = 0.1;
/** Below this, an amount alone is too common to move money into another month. */
const MIN_INCOME_MOVE = 300;

export function bookingMonth(date: Date): YearMonth {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

/**
 * Is this money in what an income entry plans? By learned key or label, else
 * by amount (±10 %, from 300 €): a salary rarely names itself "Gehalt".
 */
export function incomeFits(entry: EntryCandidate, tx: TxFacts): boolean {
  if (entry.section !== "INCOME" || tx.amount <= 0) return false;
  if (describes(entry, tx)) return true;
  return (
    !entry.matchKey &&
    tx.amount >= MIN_INCOME_MOVE &&
    Math.abs(entry.amount - tx.amount) <= entry.amount * INCOME_TOLERANCE
  );
}

/** Is the booking dated in the last days of its month (see isMonthEndDay)? */
export function isMonthEndBooking(bookingDate: Date): boolean {
  const days = new Date(Date.UTC(bookingDate.getUTCFullYear(), bookingDate.getUTCMonth() + 1, 0)).getUTCDate();
  return isMonthEndDay(bookingDate.getUTCDate(), days);
}

/**
 * The month a booking counts for: the next month when it is money in at the
 * end of its month and an income entry of the next month fits it
 * (`nextIncome` = that month's income entries, or the Standardplan's when the
 * month does not exist yet) or its sender is one of `nextMonthSenders` (rule
 * keys), else its calendar month.
 */
export function countingMonth(
  tx: TxFacts & { bookingDate: Date },
  nextIncome: readonly EntryCandidate[],
  nextMonthSenders: ReadonlySet<string> = new Set(),
): YearMonth {
  const booked = bookingMonth(tx.bookingDate);
  if (tx.amount <= 0 || !isMonthEndBooking(tx.bookingDate)) return booked;
  const known = tx.key !== null && nextMonthSenders.has(tx.key);
  return known || nextIncome.some((e) => incomeFits(e, tx)) ? nextMonth(booked) : booked;
}
