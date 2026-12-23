// Display helpers for transactions. Client-safe.

import type { TransactionSource } from "@prisma/client";

import type { SectionLabels } from "@/lib/section-labels";
import type { ColumnOption, ManualChoice } from "@/lib/transactions";

export const SOURCE_LABEL: Record<TransactionSource, string> = {
  MANUAL: "Von Hand",
  DKB_GIRO: "DKB",
  DKB_CARD: "DKB Kreditkarte",
  PAYPAL: "PayPal",
  BANK_SYNC: "Bank",
  SPLIT: "Aufgeteilt",
};

/** Why an assignment or a split was refused. */
export const ASSIGN_FAILED: Record<string, string> = {
  "not-found": "Diesen Umsatz gibt es nicht mehr.",
  "no-month": "Dieser Monat hat noch keinen Plan. Leg ihn zuerst unter „Monat“ an.",
  "no-column": "Diese Kategorie gibt es in dem Monat nicht.",
  sum: "Die Beträge ergeben nicht den ganzen Umsatz.",
  duplicate: "Jede Kategorie nur einmal.",
};

const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", timeZone: "UTC" });
const shortDayFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

/** `2026-03-27` → "27. März". */
export function formatDay(iso: string): string {
  return dayFormat.format(new Date(`${iso}T00:00:00Z`));
}

/** `2026-03-27` → "27. März" in short form ("27. Dez."). */
export function formatShortDay(iso: string): string {
  return shortDayFormat.format(new Date(`${iso}T00:00:00Z`));
}

const monthNameFormat = new Intl.DateTimeFormat("de-DE", { month: "long" });

/** 12 → "Dezember" (the year is in the month chip). */
export function formatMonthName(month: number): string {
  return monthNameFormat.format(new Date(2000, month - 1));
}

export function formatMonth(year: number, month: number): string {
  return monthFormat.format(new Date(year, month - 1));
}

export function choiceLabel(choice: ManualChoice, columns: readonly ColumnOption[] | null, sections: SectionLabels): string {
  if (choice.kind === "ignore") return "Ignorieren";
  if (choice.kind === "section") return sections[choice.section].one;
  return columns?.find((c) => c.id === choice.columnId)?.name ?? "Kategorie";
}

/** Signed money for lists: "+2.450,00 €" for income, "−3,20 €" for spending. */
export function formatSigned(amount: number, currency: string): string {
  const abs = new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(Math.abs(amount));
  if (amount === 0) return abs;
  return amount > 0 ? `+${abs}` : `−${abs}`;
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

/** Cents → "13,99 €". */
export function formatCents(cents: number): string {
  return euro.format(cents / 100);
}
