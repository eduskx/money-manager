// Pure matching behind two kinds of "the same money, seen twice":
//
// 1. PayPal ↔ bank. A PayPal purchase paid by direct debit shows up in the
//    PayPal export (payment −X to the merchant, plus "Bankgutschrift auf
//    PayPal-Konto" +X, the funding) and in the bank export ("PayPal Europe
//    …" −X). Without pairing, the purchase counts twice in the actuals.
// 2. Bank CSV ↔ bank sync. The same DKB account imported as CSV and fetched
//    through Enable Banking: the ids differ, the bookings are the same.
//
// Client-safe: no Prisma, no Node APIs. The database side lives in
// src/lib/transaction-reconcile.ts.

/** A bank row that debited or credited PayPal. */
export type BankSide = {
  id: string;
  /** ISO `YYYY-MM-DD`. */
  date: string;
  /** Signed cents. */
  amountMinor: number;
  /** Normalized merchant from "Ihr Einkauf bei …", if the purpose names one. */
  merchant: string | null;
};

/** A row of the PayPal export that a bank row can be the other half of. */
export type PaypalSide = {
  id: string;
  date: string;
  amountMinor: number;
  /**
   * `transfer`: money between PayPal and the bank (the funding of a
   * purchase, a top-up, a payout). Its bank half has the opposite sign.
   * `payment`: the purchase or refund itself. Its bank half has the same
   * sign; used when the export has no funding row for it.
   */
  kind: "transfer" | "payment";
  merchant: string | null;
};

export type Pair = { bankId: string; paypalId: string };

/**
 * How far the bank booking may be from the PayPal one, in days. PayPal
 * collects the direct debit one to a few business days later; a weekend
 * and a holiday make six.
 */
export const PAYPAL_WINDOW = { before: 1, after: 6 } as const;

const DAY_MS = 86_400_000;

/** Whole days from `a` to `b` (both ISO dates). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** A possible pair; `left` and `right` come from the two sides. */
type Candidate = { left: string; right: string; score: number[] };

/** Lexicographic compare of score tuples (lower is better). */
function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Takes the best candidates first; each id is used at most once. */
function greedy(candidates: Candidate[]): { left: string; right: string }[] {
  candidates.sort((a, b) => compareScores(a.score, b.score));
  const usedLeft = new Set<string>();
  const usedRight = new Set<string>();
  const pairs: { left: string; right: string }[] = [];
  for (const c of candidates) {
    if (usedLeft.has(c.left) || usedRight.has(c.right)) continue;
    usedLeft.add(c.left);
    usedRight.add(c.right);
    pairs.push({ left: c.left, right: c.right });
  }
  return pairs;
}

/**
 * Pairs bank rows with the PayPal rows they mirror. Amounts must match to
 * the cent (EUR only, the caller filters). Funding rows are preferred: they
 * are the exact accounting counterpart and also cover purchases paid partly
 * from the PayPal balance. Among equals, a matching merchant wins, then the
 * smaller date gap.
 */
export function pairPaypal(bank: readonly BankSide[], paypal: readonly PaypalSide[]): Pair[] {
  const candidates: Candidate[] = [];
  for (const b of bank) {
    for (const p of paypal) {
      const expected = p.kind === "transfer" ? -p.amountMinor : p.amountMinor;
      if (b.amountMinor !== expected || b.amountMinor === 0) continue;
      const gap = daysBetween(p.date, b.date);
      if (gap < -PAYPAL_WINDOW.before || gap > PAYPAL_WINDOW.after) continue;
      const merchantMatch = b.merchant !== null && b.merchant === p.merchant;
      candidates.push({
        left: b.id,
        right: p.id,
        score: [p.kind === "transfer" ? 0 : 1, merchantMatch ? 0 : 1, Math.abs(gap)],
      });
    }
  }
  return greedy(candidates).map((p) => ({ bankId: p.left, paypalId: p.right }));
}

/** One booking of an own account, from either the CSV or the bank sync. */
export type AccountBooking = {
  id: string;
  /** Own account (IBAN), compared without spaces and case. */
  account: string;
  date: string;
  amountMinor: number;
  currency: string;
};

/** IBANs compare without spaces and case ("DE00 1203…" = "de001203…"). */
export function normalizeAccount(account: string): string {
  return account.replace(/\s+/g, "").toUpperCase();
}

/**
 * The incoming bookings that the other source already has. A match needs
 * the same account, amount and currency and at most one day between the
 * booking dates (exact dates are paired first); each existing booking
 * absorbs one incoming one, so two equal coffees stay two.
 *
 * `coverage` is the date range the other source holds per account: outside
 * of it nothing counts as a duplicate, because the other source cannot have
 * that booking at all.
 */
export function findCrossSourceDuplicates(
  incoming: readonly AccountBooking[],
  existing: readonly AccountBooking[],
  coverage: ReadonlyMap<string, { from: string; to: string }>,
): Set<string> {
  const candidates: Candidate[] = [];
  for (const n of incoming) {
    const account = normalizeAccount(n.account);
    const range = coverage.get(account);
    if (!range || n.date < range.from || n.date > range.to) continue;
    for (const e of existing) {
      if (normalizeAccount(e.account) !== account) continue;
      if (e.amountMinor !== n.amountMinor || e.currency !== n.currency) continue;
      const gap = Math.abs(daysBetween(e.date, n.date));
      if (gap > 1) continue;
      candidates.push({ left: n.id, right: e.id, score: [gap] });
    }
  }
  return new Set(greedy(candidates).map((p) => p.left));
}
