import { DEFAULT_RANGE, HISTORY_RANGES, isWeekRange, type HistoryRange } from "@/lib/analytics";
import { monthQuery, type MonthRef } from "@/lib/month-params";

/**
 * `?zeit=4w|8w|3m|6m|12m` (6 months by default). Links from before the one
 * filter (`?zeit=wochen`, `?monate=12`) keep working.
 */
export function parseRange({ zeit, monate }: { zeit?: string; monate?: string }): HistoryRange {
  const wanted = zeit === "wochen" ? "8w" : (zeit ?? `${monate}m`);
  return HISTORY_RANGES.find((r) => r === wanted) ?? DEFAULT_RANGE;
}

/** The range as a query part, undefined for the default. */
export function rangeQuery(range: HistoryRange): string | undefined {
  return range === DEFAULT_RANGE ? undefined : `zeit=${range}`;
}

/**
 * Link to the overview or a category page. Months keep ?y=&m=; weeks always
 * end with the running one and need no month.
 */
export function verlaufHref(month: MonthRef, category?: string, range: HistoryRange = DEFAULT_RANGE): string {
  const base = category ? "/dashboard/verlauf/kategorie" : "/dashboard/verlauf";
  const params = new URLSearchParams(isWeekRange(range) ? "" : monthQuery(month).slice(1));
  if (range !== DEFAULT_RANGE) params.set("zeit", range);
  if (category) params.set("name", category);
  return `${base}?${params.toString()}`;
}

/** The current page in every range, for the filter. */
export function rangeHrefs(month: MonthRef, category?: string): Record<HistoryRange, string> {
  return Object.fromEntries(HISTORY_RANGES.map((r) => [r, verlaufHref(month, category, r)])) as Record<
    HistoryRange,
    string
  >;
}
