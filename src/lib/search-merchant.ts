// The merchant card above search results (L4, Edu's pick A): when every
// result is the same merchant, the search shows it with "Umbenennen" and
// "Kategorie". Pure and client-safe; the DB side is transaction-search.ts
// and merchant-category.ts.

/** One search result, reduced to what the card needs. */
export type MerchantRow = {
  /** `merchantNameKey`: the key own names are stored under. */
  nameKey: string | null;
  /** `merchantKey`: the key rules are stored under (null: no rule possible). */
  ruleKey: string | null;
  amount: number;
  currency: string;
  ignored: boolean;
  /** Category name for an expense, else null. */
  category: string | null;
};

export type MerchantSummary = {
  key: string;
  /** Null when the bookings allow no rule (e.g. PayPal without a shop). */
  ruleKey: string | null;
  /** Average of the money out, EUR, null without any. */
  averageOut: number | null;
  /** The category most of the bookings are in, null if none is. */
  mostlyIn: string | null;
};

/** A card needs at least this many results: one booking is its own card already. */
export const MERCHANT_CARD_FROM = 2;

/**
 * The one merchant behind all search results, or null when the results
 * mix merchants (or are fewer than `minRows`; the merchant page passes 1).
 * Rows come newest first; a tie for
 * "mostly in" goes to the category of the newer booking.
 */
export function summarizeMerchant(
  rows: readonly MerchantRow[],
  minRows: number = MERCHANT_CARD_FROM,
): MerchantSummary | null {
  if (rows.length < Math.max(1, minRows)) return null;
  const key = rows[0].nameKey;
  if (!key || rows.some((r) => r.nameKey !== key)) return null;
  const ruleKey = rows[0].ruleKey && rows.every((r) => r.ruleKey === rows[0].ruleKey) ? rows[0].ruleKey : null;

  let outCents = 0;
  let outCount = 0;
  const byCategory = new Map<string, number>();
  for (const r of rows) {
    if (r.ignored) continue;
    if (r.currency === "EUR" && r.amount < 0) {
      outCents += Math.round(-r.amount * 100);
      outCount += 1;
    }
    if (r.category) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + 1);
  }
  let mostlyIn: string | null = null;
  let best = 0;
  // Map order = first seen = newest booking, so ">" keeps the newer one on a tie.
  for (const [name, count] of byCategory) {
    if (count > best) {
      mostlyIn = name;
      best = count;
    }
  }
  return {
    key,
    ruleKey,
    averageOut: outCount > 0 ? Math.round(outCents / outCount) / 100 : null,
    mostlyIn,
  };
}

/** How a booking got where it is, for `mayResort`. */
export type PlacementRow = {
  ignored: boolean;
  monthId: string | null;
  section: "INCOME" | "EXPENSE" | "RUECKLAGE" | null;
  columnId: string | null;
  ruleId: string | null;
  autoReason: "PLAN" | "MERCHANT_LIST" | "BEFORE_PLAN" | "OWN_ACCOUNT" | "TRANSFER" | "REFUND" | null;
  /** A split original is edited through its parts. */
  split: boolean;
};

/**
 * Whether "Auch die gefundenen umsortieren" may move this booking: open
 * ones, rule placements and automatic guesses. A decision by hand stays,
 * and so do transfers, refunds, savings and pre-start bookings, which
 * follow their own logic.
 */
export function mayResort(r: PlacementRow): boolean {
  if (r.split) return false;
  if (r.autoReason !== null) return r.autoReason === "PLAN" || r.autoReason === "MERCHANT_LIST";
  if (r.ruleId !== null) return true;
  const open = !r.ignored && (r.monthId === null || r.section === null || (r.section === "EXPENSE" && r.columnId === null));
  return open;
}
