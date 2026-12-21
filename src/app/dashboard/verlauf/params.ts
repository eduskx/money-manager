import { DEFAULT_RANGE, HISTORY_RANGES, type AnalyticsMode, type HistoryRange } from "@/lib/analytics";
import { monthQuery, type MonthRef } from "@/lib/month-params";

/** `?zeit=wochen` shows weeks; months are the default. */
export function parseMode(zeit: string | undefined): AnalyticsMode {
  return zeit === "wochen" ? "wochen" : "monate";
}

/** `?monate=3|6|12`: how many months the month view shows (6 by default). */
export function parseRange(monate: string | undefined): HistoryRange {
  return HISTORY_RANGES.find((r) => String(r) === monate) ?? DEFAULT_RANGE;
}

/**
 * Link to the overview or a category page in a view. Months keep ?y=&m=
 * and a range other than the default; weeks need neither.
 */
export function verlaufHref(
  mode: AnalyticsMode,
  month: MonthRef,
  category?: string,
  range: HistoryRange = DEFAULT_RANGE,
): string {
  const base = category ? "/dashboard/verlauf/kategorie" : "/dashboard/verlauf";
  const params = new URLSearchParams(mode === "monate" ? monthQuery(month).slice(1) : "zeit=wochen");
  if (mode === "monate" && range !== DEFAULT_RANGE) params.set("monate", String(range));
  if (category) params.set("name", category);
  return `${base}?${params.toString()}`;
}
