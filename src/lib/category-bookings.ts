// Pure helpers for the bookings in the category sheet (L3, Edu's pick C,
// 2026-12-19). Client-safe: no Prisma.

export type CategoryTransaction = {
  id: string;
  /** Merchant as the app shows it (own merchant name, else the bank's). */
  merchant: string;
  /** The household's own title for this one booking, or null. */
  customTitle: string | null;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Money out is positive (a refund negative), like the category's actual. */
  amount: number;
  /** Booking text for the detail sheet ("REWE SAGT DANKE 4265…"). */
  bankText: string | null;
  /** Merchant key a rule can learn ("Rewe immer hierhin"), null without one. */
  key: string | null;
  /** A rule already sends this merchant to this category. */
  ruleHere: boolean;
  /** The plan entry this booking pays ("Miete"), shown as a pill. */
  entryLabel: string | null;
};

export const MAX_CUSTOM_TITLE = 60;

/** An own title: trimmed, at most 60 characters; empty clears it (null). */
export function cleanCustomTitle(input: string): string | null | undefined {
  const name = input.replace(/\s+/g, " ").trim();
  if (name.length === 0) return null;
  return name.length > MAX_CUSTOM_TITLE ? undefined : name;
}

const MONTHS_SHORT = ["Jan", "Feb", "März", "Apr", "Mai", "Juni", "Juli", "Aug", "Sep", "Okt", "Nov", "Dez"];

/** "7. Dez" for `2026-12-07`. */
export function bookingDay(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${d}. ${MONTHS_SHORT[m - 1]}`;
}

/** The row's heading: the own title if set, else the merchant. */
export function bookingHeading(t: Pick<CategoryTransaction, "merchant" | "customTitle">): string {
  return t.customTitle ?? t.merchant;
}

/** Second line: the merchant only when an own title replaced it, then the day. */
export function bookingSubline(t: Pick<CategoryTransaction, "merchant" | "customTitle" | "date">): string {
  return t.customTitle ? `${t.merchant} · ${bookingDay(t.date)}` : bookingDay(t.date);
}
