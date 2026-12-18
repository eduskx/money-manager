// Splitting one transaction across categories (pure, client-safe).
//
// A split replaces the original in the budget by its parts: each part has
// its own share and assignment, the original is ignored so the money counts
// once (see splitTransaction in transaction-split.ts).

export type SplitTarget =
  | { kind: "column"; columnId: string }
  | { kind: "section"; section: "INCOME" | "RUECKLAGE" };

export type SplitPart = { target: SplitTarget; /** Unsigned share in cents. */ cents: number };

/** At most this many parts; a receipt with more is better as separate entries. */
export const MAX_SPLIT_PARTS = 6;

export type SplitError = "too-few" | "too-many" | "not-positive" | "sum" | "duplicate";

/**
 * Checks parts against the transaction's amount (signed, in cents). Every
 * share is positive and the shares add up to the whole amount exactly; one
 * target appears once (two parts in one category are one part).
 */
export function validateSplit(totalCents: number, parts: readonly SplitPart[]): SplitError | null {
  if (parts.length < 2) return "too-few";
  if (parts.length > MAX_SPLIT_PARTS) return "too-many";
  if (parts.some((p) => !Number.isInteger(p.cents) || p.cents <= 0)) return "not-positive";
  const sum = parts.reduce((s, p) => s + p.cents, 0);
  if (sum !== Math.abs(totalCents)) return "sum";
  const keys = new Set(parts.map((p) => targetKey(p.target)));
  if (keys.size !== parts.length) return "duplicate";
  return null;
}

export function targetKey(t: SplitTarget): string {
  return t.kind === "column" ? `c:${t.columnId}` : `s:${t.section}`;
}

/**
 * The share the last part gets: what is left of the whole amount after the
 * others (cents, unsigned). Negative when the others already exceed it.
 */
export function remainderCents(totalCents: number, otherCents: readonly number[]): number {
  return Math.abs(totalCents) - otherCents.reduce((s, c) => s + c, 0);
}

/** Signed amount of a part: same direction as the original. */
export function signedPart(totalCents: number, cents: number): number {
  return totalCents < 0 ? -cents : cents;
}
