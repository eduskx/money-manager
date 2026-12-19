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

/**
 * Pages that show one month and read it from ?y=&m=. Navigating between them
 * keeps the chosen month (see useMonthHref), every other page ignores it.
 */
const MONTH_PAGES: ReadonlyArray<string> = [
  "/dashboard",
  "/dashboard/umsaetze",
  "/dashboard/umsaetze/alle",
  // Groups merchants by the month (Edu, 2026-12-19); the merchant page's
  // back link keeps it this way.
  "/dashboard/umsaetze/haendler",
  "/dashboard/budget",
  "/dashboard/verlauf",
];

export function isMonthPage(pathname: string): boolean {
  return MONTH_PAGES.includes(pathname);
}

/** The month in the URL, or null when it is missing or invalid (no fallback). */
export function readMonthQuery(sp: { y?: string | null; m?: string | null }): MonthRef | null {
  const year = Number(sp.y);
  const month = Number(sp.m);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

/**
 * Adds the chosen month to a link that leads to a month page. Links that
 * already carry a query, or lead elsewhere, stay as they are.
 */
export function withMonth(href: string, selected: MonthRef | null): string {
  if (!selected || href.includes("?") || !isMonthPage(href)) return href;
  return `${href}${monthQuery(selected)}`;
}
