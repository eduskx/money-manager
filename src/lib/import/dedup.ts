// Stable ids for transactions from exports that carry none (banks).
// Client-safe: a pure-JS hash, no Web Crypto (async) or Node crypto.

import type { ImportedTransaction } from "./types";

/**
 * cyrb53: fast 53-bit string hash with good distribution. Not
 * cryptographic, and does not need to be: it only tells our own rows
 * apart, per user and account, where a few thousand rows exist.
 */
export function hash53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return value.toString(36);
}

type Draft = Omit<ImportedTransaction, "externalId">;

/**
 * Gives each row an id from its content. Two identical rows (same day,
 * amount, counterparty and purpose, e.g. two equal coffees) are told
 * apart by an occurrence counter, so re-importing an overlapping export
 * yields the same ids as long as the bank keeps the row order, which
 * booked rows do.
 */
export function withContentIds(
  drafts: Draft[],
  account: string | null,
): ImportedTransaction[] {
  const seen = new Map<string, number>();
  return drafts.map((draft) => {
    const key = [
      draft.source,
      account ?? "",
      draft.bookingDate,
      draft.amountMinor,
      draft.currency,
      draft.counterparty ?? "",
      draft.counterpartyIban ?? "",
      draft.purpose ?? "",
    ].join("\u001f");
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    return {
      ...draft,
      externalId: `${draft.source}:${hash53(key)}:${occurrence}`,
    };
  });
}
