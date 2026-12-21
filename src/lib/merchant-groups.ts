// Order of the "Händlernamen" page. Client-safe.
//
// Edu, 2026-12-21 (review): merchants without an own name or "Passt so" come
// first again, in their own group "Noch nicht geprüft", so a new merchant is
// at the top. The checked ones follow, grouped by whether they have bookings
// in the selected month ("Im ‹Monat›", then "Andere Monate", Edu
// 2026-12-19). Every group goes by the selected month's bookings, then all
// bookings, then name.

type Merchant = { name: string; count: number; monthCount: number; checked: boolean };

const byName = (a: Merchant, b: Merchant) => a.name.localeCompare(b.name, "de-DE", { sensitivity: "base" });
const byBookings = (a: Merchant, b: Merchant) => b.monthCount - a.monthCount || b.count - a.count || byName(a, b);

export function groupMerchants<T extends Merchant>(
  merchants: readonly T[],
): { unchecked: T[]; inMonth: T[]; other: T[] } {
  const checked = merchants.filter((m) => m.checked);
  return {
    unchecked: merchants.filter((m) => !m.checked).sort(byBookings),
    inMonth: checked.filter((m) => m.monthCount > 0).sort(byBookings),
    other: checked.filter((m) => m.monthCount === 0).sort(byBookings),
  };
}
