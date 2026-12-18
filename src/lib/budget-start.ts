// Start point of a household's budget (Edu, 2026-12-18). Client-safe: no
// Prisma. The app counts from the start month on: earlier months stay, but
// nothing carries out of them, bookings that count for them are "before
// the plan", and the start month begins with the opening balance.

export type YearMonth = { year: number; month: number };

/** The household's start point; null = counts from its first month. */
export type BudgetStart = YearMonth & { opening: number };

const index = ({ year, month }: YearMonth) => year * 12 + month;

/** Read the nullable household columns. */
export function budgetStartOf(h: {
  startYear: number | null;
  startMonth: number | null;
  openingBalance: number | { toString(): string } | null;
}): BudgetStart | null {
  if (h.startYear === null || h.startMonth === null) return null;
  return { year: h.startYear, month: h.startMonth, opening: Number(h.openingBalance ?? 0) };
}

/** First day of the month, UTC midnight (bookings are stored that way). */
export function monthStartDate({ year, month }: YearMonth): Date {
  return new Date(Date.UTC(year, month - 1, 1));
}

export function isBeforeStart(m: YearMonth, start: YearMonth | null): boolean {
  return start !== null && index(m) < index(start);
}

/** The later of two "counts from" dates; either may be missing. */
export function laterDate(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

export type OpeningSuggestion = {
  /** Balance of the budget accounts at the end of the day before the start. */
  atStart: number;
  /** Booked before the start but counted for the start month or later (salary on the 30th). */
  countedLater: number;
  /** What the start month should begin with. */
  amount: number;
};

/**
 * The opening balance from the bank: today's balance minus what was booked
 * since the start, minus money already on the account that the budget
 * counts later anyway (else that salary would count twice).
 */
export function openingSuggestion(input: {
  balance: number;
  /** Signed sum of the budget accounts' bookings from the start date on. */
  bookedSince: number;
  /** Signed sum of bookings before the start that count for the start or later. */
  countedLater: number;
}): OpeningSuggestion {
  const round = (x: number) => Math.round(x * 100) / 100;
  const atStart = round(input.balance - input.bookedSince);
  const countedLater = round(input.countedLater);
  return { atStart, countedLater, amount: round(atStart - countedLater) };
}
