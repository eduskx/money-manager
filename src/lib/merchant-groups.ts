// Order of the "Händlernamen" page (Edu, 2026-12-18): merchants without an
// own name first, most bookings first (renaming those pays off most), then
// the renamed ones alphabetically, to find them again. Client-safe.

type Merchant = { name: string; own: boolean; count: number };

const byName = (a: Merchant, b: Merchant) => a.name.localeCompare(b.name, "de-DE", { sensitivity: "base" });

export function groupMerchants<T extends Merchant>(merchants: readonly T[]): { unnamed: T[]; named: T[] } {
  return {
    unnamed: merchants.filter((m) => !m.own).sort((a, b) => b.count - a.count || byName(a, b)),
    named: merchants.filter((m) => m.own).sort(byName),
  };
}
