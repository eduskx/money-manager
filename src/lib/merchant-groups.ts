// Order of the "Händlernamen" page. Client-safe.
//
// Edu, 2026-12-19: grouped by whether the merchant has bookings in the
// selected month ("Im ‹Monat›" first, then "Andere Monate"), each group by
// number of bookings, most first. Inside the month group the bookings of that
// month decide, then all bookings. Checked or not no longer splits the list:
// a check mark on the row says it (replaced the "Noch nicht geprüft" /
// "Geprüft" sections of 2026-12-18).

type Merchant = { name: string; count: number; monthCount: number };

const byName = (a: Merchant, b: Merchant) => a.name.localeCompare(b.name, "de-DE", { sensitivity: "base" });

export function groupMerchants<T extends Merchant>(merchants: readonly T[]): { inMonth: T[]; other: T[] } {
  return {
    inMonth: merchants
      .filter((m) => m.monthCount > 0)
      .sort((a, b) => b.monthCount - a.monthCount || b.count - a.count || byName(a, b)),
    other: merchants.filter((m) => m.monthCount === 0).sort((a, b) => b.count - a.count || byName(a, b)),
  };
}
