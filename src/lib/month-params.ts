// Reads the selected month from the URL (?y=&m=). Client-safe: no Prisma.
// Shared by the start page and the budget page, which both follow the month
// chip in the header.

export type MonthRef = { year: number; month: number };

/**
 * Turns the raw search params into a valid month. Anything missing or out of
 * range falls back to the current month of `now`.
 */
export function parseMonthParams(
  sp: { y?: string; m?: string },
  now: Date = new Date(),
): MonthRef {
  let year = Number(sp.y);
  let month = Number(sp.m);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    year = now.getFullYear();
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    month = now.getMonth() + 1;
  }
  return { year, month };
}

/** `?y=2026&m=12`, the query string both pages understand. */
export function monthQuery({ year, month }: MonthRef): string {
  return `?y=${year}&m=${month}`;
}

/**
 * Days that the free amount has to last, for the "≈ x € / Tag" hint:
 * the current month counts from today to its last day (today included),
 * a future month counts all its days, a past month has none (null).
 */
export function daysLeftInMonth(
  { year, month }: MonthRef,
  now: Date = new Date(),
): number | null {
  const daysInMonth = new Date(year, month, 0).getDate();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  if (year === nowYear && month === nowMonth) {
    return daysInMonth - now.getDate() + 1;
  }
  const isFuture = year > nowYear || (year === nowYear && month > nowMonth);
  return isFuture ? daysInMonth : null;
}
