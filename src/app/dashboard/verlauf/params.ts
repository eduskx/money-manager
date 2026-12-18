import type { AnalyticsMode } from "@/lib/analytics";
import { monthQuery, type MonthRef } from "@/lib/month-params";

/** `?zeit=wochen` shows weeks; months are the default. */
export function parseMode(zeit: string | undefined): AnalyticsMode {
  return zeit === "wochen" ? "wochen" : "monate";
}

/** Link to the overview or a category page in a view (months keep ?y=&m=). */
export function verlaufHref(mode: AnalyticsMode, month: MonthRef, category?: string): string {
  const base = category ? "/dashboard/verlauf/kategorie" : "/dashboard/verlauf";
  const params = new URLSearchParams(mode === "monate" ? monthQuery(month).slice(1) : "zeit=wochen");
  if (category) params.set("name", category);
  return `${base}?${params.toString()}`;
}
