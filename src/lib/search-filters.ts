// Filters of the transaction search (pure, client-safe): parsing the URL
// and turning the period into a date range.

import type { MonthRef } from "@/lib/month-params";

export type SearchType = "all" | "out" | "in";
export type SearchPeriod = "all" | "3m" | "year" | "lastyear";

/** Both ends included; one single month has `from` equal to `to`. */
export type MonthRange = { from: MonthRef; to: MonthRef };

export type SearchFilters = {
  q: string;
  type: SearchType;
  /** Lower-case category name, "einnahme" or "ruecklage"; null = every category. */
  category: string | null;
  period: SearchPeriod;
  /** Months the bookings count for. Set, it takes the place of `period`. */
  months: MonthRange | null;
};

export const PERIOD_LABEL: Record<SearchPeriod, string> = {
  all: "Gesamter Zeitraum",
  "3m": "Letzte 3 Monate",
  year: "Dieses Jahr",
  lastyear: "Letztes Jahr",
};

export const MAX_QUERY_LENGTH = 80;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parseMonth(value: string): MonthRef | null {
  const m = value.match(/^(20\d{2})-(0[1-9]|1[0-2])$/);
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null;
}

function formatMonthParam({ year, month }: MonthRef): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** The range between two months in either order; the order they were picked in does not matter. */
export function monthRange(a: MonthRef, b: MonthRef): MonthRange {
  return a.year * 12 + a.month <= b.year * 12 + b.month ? { from: a, to: b } : { from: b, to: a };
}

/** Reads `?q=&typ=&kat=&zeit=&von=&bis=`; anything unknown falls back to the default. */
export function parseSearchParams(params: Record<string, string | string[] | undefined>): SearchFilters {
  const type = one(params.typ);
  const period = one(params.zeit);
  const from = parseMonth(one(params.von));
  const to = parseMonth(one(params.bis));
  const months = from || to ? monthRange((from ?? to)!, (to ?? from)!) : null;
  const category = one(params.kat).trim().toLowerCase().slice(0, 60);
  return {
    q: one(params.q).trim().slice(0, MAX_QUERY_LENGTH),
    type: type === "out" || type === "in" ? type : "all",
    category: category || null,
    period: !months && (period === "3m" || period === "year" || period === "lastyear") ? period : "all",
    months,
  };
}

/** The filters as a query string (defaults left out), with a leading "?" or empty. */
export function searchQuery(f: SearchFilters): string {
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.type !== "all") params.set("typ", f.type);
  if (f.category) params.set("kat", f.category);
  if (f.months) {
    params.set("von", formatMonthParam(f.months.from));
    params.set("bis", formatMonthParam(f.months.to));
  } else if (f.period !== "all") params.set("zeit", f.period);
  const s = params.toString();
  return s ? `?${s}` : "";
}

/** Booking-date range of a period, `[from, to)` at UTC midnight; null = open. */
export function periodRange(period: SearchPeriod, today: Date): { from: Date | null; to: Date | null } {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  switch (period) {
    case "3m":
      // This month and the two before it.
      return { from: new Date(Date.UTC(y, m - 2, 1)), to: null };
    case "year":
      return { from: new Date(Date.UTC(y, 0, 1)), to: null };
    case "lastyear":
      return { from: new Date(Date.UTC(y - 1, 0, 1)), to: new Date(Date.UTC(y, 0, 1)) };
    default:
      return { from: null, to: null };
  }
}

/**
 * An amount typed into the search ("13,99", "13.99", "-890"), unsigned, or
 * null when the text is not a plain amount.
 */
export function searchAmount(q: string): number | null {
  const m = q.replace(/\s|€/g, "").match(/^[-+−]?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?$/);
  if (!m) return null;
  const whole = m[1].replace(/\./g, "");
  // "1.234" is a thousands dot, "12.5" a decimal one.
  if (m[1].includes(".") && !m[2]) return Number(whole);
  return Number(`${whole}.${m[2] ?? "0"}`);
}
