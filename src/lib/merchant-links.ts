// Links to a merchant's page from anywhere in the app, and its way back.
// Client-safe.

const ORIGINS = {
  verlauf: { href: "/dashboard/verlauf", label: "Verlauf" },
  abos: { href: "/dashboard/umsaetze/abos", label: "Abos & Verträge" },
} as const;

export type MerchantOrigin = keyof typeof ORIGINS;

/** `from` sets where the page's back link leads; the merchant list by default. */
export function merchantHref(key: string, from?: MerchantOrigin): string {
  return `/dashboard/umsaetze/haendler/${encodeURIComponent(key)}${from ? `?aus=${from}` : ""}`;
}

/** Back link of the merchant page for its `?aus=`. */
export function merchantBack(aus: string | undefined): { href: string; label: string } {
  return aus === "verlauf" || aus === "abos"
    ? ORIGINS[aus]
    : { href: "/dashboard/umsaetze/haendler", label: "Händlernamen" };
}
