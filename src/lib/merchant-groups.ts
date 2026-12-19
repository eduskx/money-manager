// Order of the "Händlernamen" page (Edu, 2026-12-18): merchants not checked
// yet first, most bookings first (renaming those pays off most), then the
// checked ones (own name or "Passt so", L4) alphabetically, to find them
// again. Client-safe.

type Merchant = { name: string; checked: boolean; count: number };

const byName = (a: Merchant, b: Merchant) => a.name.localeCompare(b.name, "de-DE", { sensitivity: "base" });

export function groupMerchants<T extends Merchant>(merchants: readonly T[]): { open: T[]; checked: T[] } {
  return {
    open: merchants.filter((m) => !m.checked).sort((a, b) => b.count - a.count || byName(a, b)),
    checked: merchants.filter((m) => m.checked).sort(byName),
  };
}
