// Refunds: money back from a shop belongs to the category of the purchase,
// not to the income. Client-safe: no Prisma. The DB side lives in
// src/lib/transaction-refunds.ts.
//
// A refund is recognized by a reference it shares with an earlier purchase
// (Amazon order number "028-5934586-0241965", an invoice or customer
// number). A merchant name alone is not enough: "Amazon" refunds one order
// and sells the next one into another category.

/** A reference: at least this long, with at least MIN_DIGITS digits. */
const MIN_TOKEN_LENGTH = 8;
const MIN_DIGITS = 6;
/** A refund this long after the purchase is something else. */
export const MAX_REFUND_DAYS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * References in a purpose text: order, invoice or customer numbers.
 * "028-5934586-0241965 Amazon.de 11Q2PQ…" → ["028-5934586-0241965"].
 * Tokens that are mostly letters (Amazon's per-booking codes) are left out.
 */
export function referenceTokens(purpose: string | null): string[] {
  if (!purpose) return [];
  return purpose
    .split(/[\s,;/]+/)
    .map((t) => t.replace(/^[^0-9A-Za-z]+|[^0-9A-Za-z]+$/g, ""))
    .filter((t) => t.length >= MIN_TOKEN_LENGTH && (t.match(/\d/g)?.length ?? 0) >= MIN_DIGITS)
    .filter((t) => /^[\d-]+$/.test(t) || (t.match(/\d/g)?.length ?? 0) * 2 >= t.length);
}

export type Purchase = {
  id: string;
  purpose: string | null;
  bookingDate: Date;
  /** Signed, negative for a purchase. */
  amount: number;
};

export type RefundCandidate = {
  purpose: string | null;
  bookingDate: Date;
  /** Signed, positive for a refund. */
  amount: number;
};

/**
 * The purchase this money in refunds, or null: the latest purchase before
 * it (up to MAX_REFUND_DAYS) that shares a reference and cost at least as
 * much as comes back.
 */
export function refundedPurchase<P extends Purchase>(refund: RefundCandidate, purchases: readonly P[]): P | null {
  if (refund.amount <= 0) return null;
  const tokens = new Set(referenceTokens(refund.purpose));
  if (tokens.size === 0) return null;
  const refundDay = refund.bookingDate.getTime();
  let best: P | null = null;
  for (const p of purchases) {
    if (p.amount >= 0 || -p.amount + 0.005 < refund.amount) continue;
    const age = (refundDay - p.bookingDate.getTime()) / DAY_MS;
    if (age < 0 || age > MAX_REFUND_DAYS) continue;
    if (!referenceTokens(p.purpose).some((t) => tokens.has(t))) continue;
    if (!best || p.bookingDate > best.bookingDate) best = p;
  }
  return best;
}
