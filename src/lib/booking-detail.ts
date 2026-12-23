// The detail of one booking (T1, Edu's pick A, 2026-12-22): the one sheet
// every tab opens for a booking. Types and pure helpers, client-safe.

import type { TransactionSource } from "@prisma/client";

import { addMonths, firstInstallment, isInstallment, type Installment } from "@/lib/installments";
import { isMonthly, isRepeatMonths, REPEAT_LABEL, type Recurrence, type RepeatMonths } from "@/lib/recurrence";
import type { SectionLabels } from "@/lib/section-labels";
import { similarAmount } from "@/lib/subscriptions";
import { installmentInText } from "@/lib/plan-suggestions";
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
  /** The rhythm of the entry it pays; null = it does not repeat ("Nein"). */
  repeat: BookingRepeat | null;
  /** Money out of a category (or still open): can become a repeating entry. */
  canRepeat: boolean;
  /** The Rate it pays ("Rate 3 von 12"), and the entry that links them. */
  rate: (BookingRate & { entryId: string }) | null;
  /** Raten that run in its month: it can pay one of them. */
  rates: BookingRate[];
  /** What the app knows about a possible installment. */
  rateHint: RateHint;
  /** The merchant's page and how many bookings it lists; null without a name. */
  merchantPage: { key: string; count: number } | null;
  /** One share of a split booking: can't be split again. */
  part: boolean;
};

export type BookingRate = {
  id: string;
  label: string;
  amount: number;
  /** Which installment falls into the booking's month. */
  number: number;
  count: number;
};

export type BookingRepeat = {
  every: RepeatMonths;
  installment: { count: number; first: YearMonth } | null;
  dueDay: number | null;
};

export type RateHint = {
  /** Month of the first installment, as far as the app can tell. */
  first: YearMonth;
  /** Number of installments when the bank text names it. */
  count: number | null;
  /** Earlier bookings of the merchant that look like installments of this one. */
  earlier: number;
};

export type BookingKind = "EXPENSE" | "INCOME" | "RUECKLAGE" | "IGNORE";

export function kindLabel(kind: BookingKind, sections: SectionLabels): string {
  if (kind === "EXPENSE") return "Ausgabe";
  return kind === "IGNORE" ? "Ignoriert" : sections[kind].one;
}

export function kindOf(place: ManualChoice | null): BookingKind | null {
  if (!place) return null;
  if (place.kind === "ignore") return "IGNORE";
  return place.kind === "column" ? "EXPENSE" : place.section;
}

export function sameMonth(a: YearMonth, b: YearMonth): boolean {
  return a.year === b.year && a.month === b.month;
}

/** The month `by` months later (or earlier). */
export const shiftMonth = addMonths;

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

export function repeatOf(entry: Recurrence & Installment & { dueDay: number | null }): BookingRepeat {
  return {
    every: isMonthly(entry) || !isRepeatMonths(entry.repeatMonths) ? 1 : entry.repeatMonths,
    installment: isInstallment(entry) ? { count: entry.installmentCount, first: firstInstallment(entry) } : null,
    dueDay: entry.dueDay,
  };
}

const monthIndex = ({ year, month }: YearMonth) => year * 12 + (month - 1);

/** Months from `from` to `to`, both included: 1 for the same month. */
export function countMonths(from: YearMonth, to: YearMonth): number {
  return monthIndex(to) - monthIndex(from) + 1;
}

/** "Jeden Monat", "Jährlich" … */
export function repeatLabel(every: RepeatMonths): string {
  return every === 1 ? "Jeden Monat" : REPEAT_LABEL[every];
}

/** The value of the row "Wiederholt sich". */
export function repeatText(repeat: BookingRepeat | null, month: YearMonth): string {
  if (!repeat) return "Nein";
  if (!repeat.installment) return repeatLabel(repeat.every);
  const { first, count } = repeat.installment;
  return `Rate ${countMonths(first, month)} von ${count}`;
}

/**
 * Where an installment plan of this booking probably began: the number in
 * the bank text ("Rate 3 von 12"), else the merchant's bookings of about the
 * same amount in the months right before it, without a gap.
 */
export function guessRate(
  booking: { month: YearMonth; cents: number; date: string; text: string },
  others: readonly { month: YearMonth; cents: number }[],
): RateHint {
  const months = new Set(others.filter((o) => similarAmount(o.cents, booking.cents)).map((o) => monthIndex(o.month)));
  const at = monthIndex(booking.month);
  let earlier = 0;
  while (months.has(at - earlier - 1)) earlier++;
  const named = installmentInText(booking.text, booking.date);
  return {
    first: shiftMonth(booking.month, named ? 1 - named.number : -earlier),
    count: named?.count ?? null,
    earlier: named ? Math.min(earlier, named.number - 1) : earlier,
  };
}
