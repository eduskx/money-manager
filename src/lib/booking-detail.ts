// The detail of one booking (T1, Edu's pick A, 2026-12-22): the one sheet
// every tab opens for a booking. Types and pure helpers, client-safe.

import type { TransactionSource } from "@prisma/client";

import type { ManualChoice } from "@/lib/transactions";

export type YearMonth = { year: number; month: number };

export type DetailColumn = {
  id: string;
  name: string;
  emoji: string | null;
  fixed: boolean;
  budgetLimit: number | null;
};

/** A month with a plan the booking can count for. */
export type DetailMonth = YearMonth & { columns: DetailColumn[] };

export type BookingDetail = {
  id: string;
  /** Merchant as the app shows it (own merchant name, else the bank's). */
  merchant: string;
  /** The household's own title for this one booking, or null. */
  customTitle: string | null;
  /** What the bank wrote, null when it adds nothing. */
  bankText: string | null;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Signed: negative = money out. */
  amount: number;
  currency: string;
  source: TransactionSource;
  /** Null while it waits in "Zu prüfen". */
  place: ManualChoice | null;
  /** The month it counts for (for an open one: the month it would). */
  month: YearMonth;
  /** Months it can count for, oldest first; only those with a plan. */
  months: DetailMonth[];
  /** A rule can be learned from it ("Immer so zuordnen"). */
  canLearn: boolean;
  /** A rule already sends this merchant to this place. */
  always: boolean;
  /** The plan entry it pays ("Miete"). */
  entryLabel: string | null;
  /** The merchant's page and how many bookings it lists; null without a name. */
  merchantPage: { key: string; count: number } | null;
  /** One share of a split booking: can't be split again. */
  part: boolean;
};

export type BookingKind = "EXPENSE" | "INCOME" | "RUECKLAGE" | "IGNORE";

export const KIND_LABEL: Record<BookingKind, string> = {
  EXPENSE: "Ausgabe",
  INCOME: "Einnahme",
  RUECKLAGE: "Rücklage",
  IGNORE: "Ignoriert",
};

export function kindOf(place: ManualChoice | null): BookingKind | null {
  if (!place) return null;
  if (place.kind === "ignore") return "IGNORE";
  return place.kind === "column" ? "EXPENSE" : place.section;
}

export function sameMonth(a: YearMonth, b: YearMonth): boolean {
  return a.year === b.year && a.month === b.month;
}

/** The month `by` months later (or earlier). */
export function shiftMonth({ year, month }: YearMonth, by: number): YearMonth {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * Months offered under "Zählt für": the booking's own month, the one before
 * and after it, and the month it counts for now.
 */
export function monthChoices(booked: YearMonth, counts: YearMonth): YearMonth[] {
  const all = [shiftMonth(booked, -1), booked, shiftMonth(booked, 1)];
  if (!all.some((m) => sameMonth(m, counts))) all.push(counts);
  return all.sort((a, b) => a.year - b.year || a.month - b.month);
}

/**
 * The same place in another month. Categories belong to one month, so a
 * category is found again by its name; null when that month has none.
 */
export function placeInMonth(
  place: ManualChoice,
  from: readonly DetailColumn[],
  to: readonly DetailColumn[],
): ManualChoice | null {
  if (place.kind !== "column") return place;
  const name = from.find((c) => c.id === place.columnId)?.name.trim().toLowerCase();
  const match = name === undefined ? undefined : to.find((c) => c.name.trim().toLowerCase() === name);
  return match ? { kind: "column", columnId: match.id } : null;
}
