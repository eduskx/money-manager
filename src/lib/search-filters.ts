// Filters of "Alle Umsätze" (pure, client-safe): reading and writing the URL,
// and the month range with its label.

import type { MonthRef } from "@/lib/month-params";

export type SearchType = "all" | "out" | "in";

/** Both ends included; one single month has `from` equal to `to`. */
export type MonthRange = { from: MonthRef; to: MonthRef };

export type SearchFilters = {
  q: string;
  type: SearchType;
  /** Lower-case category name, "einnahme" or "ruecklage"; null = every category. */
  category: string | null;
  /** Months the bookings count for; null = every month. */
  months: MonthRange | null;
};

export const NO_FILTERS: SearchFilters = { q: "", type: "all", category: null, months: null };

export const ALL_BOOKINGS = "/dashboard/umsaetze/alle";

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

/** Reads `?q=&typ=&kat=&von=&bis=`; anything unknown falls back to the default. */
export function parseSearchParams(params: Record<string, string | string[] | undefined>): SearchFilters {
  const type = one(params.typ);
  const from = parseMonth(one(params.von));
  const to = parseMonth(one(params.bis));
  const months = from || to ? monthRange((from ?? to)!, (to ?? from)!) : null;
  const category = one(params.kat).trim().toLowerCase().slice(0, 60);
  return {
    q: one(params.q).trim().slice(0, MAX_QUERY_LENGTH),
    type: type === "out" || type === "in" ? type : "all",
    category: category || null,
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
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

/** The list with these filters. */
export function bookingsHref(filters: Partial<SearchFilters>): string {
  return `${ALL_BOOKINGS}${searchQuery({ ...NO_FILTERS, ...filters })}`;
}

const MONTH_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const MONTH_LONG = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

/** "Dezember 2026", "Okt – Dez 2026", "Nov 2025 – Feb 2026" or "Alle Monate". */
export function monthRangeLabel(range: MonthRange | null): string {
  if (!range) return "Alle Monate";
  const { from, to } = range;
  if (from.year !== to.year) {
    return `${MONTH_SHORT[from.month - 1]} ${from.year} – ${MONTH_SHORT[to.month - 1]} ${to.year}`;
  }
  if (from.month === to.month) return `${MONTH_LONG[from.month - 1]} ${from.year}`;
  return `${MONTH_SHORT[from.month - 1]} – ${MONTH_SHORT[to.month - 1]} ${to.year}`;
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
