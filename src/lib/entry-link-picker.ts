// Linking a booking to a plan entry by hand ("Umsatz auswählen"): which
// bookings the picker offers and in which order, and whether the entry may
// learn the sender. Client-safe: no Prisma. Database side:
// src/lib/entry-manual-link.ts.

import { describes, type EntryCandidate, type TxFacts, type YearMonth } from "@/lib/entry-match";

/** Days before the entry's month the picker reaches back (older salary, late bills). */
export const PICKER_DAYS_BEFORE = 92;
/** Days after the entry's month (a bill paid a few days late). */
export const PICKER_DAYS_AFTER = 7;
/** At most this many bookings in the picker. */
export const PICKER_LIMIT = 150;

/** Money in pays income, money out everything else. */
export function sameDirection(section: EntryCandidate["section"], amount: number): boolean {
  return section === "INCOME" ? amount > 0 : amount < 0;
}

/** First and last booking day (UTC midnight) the picker shows for a month. */
export function pickerRange({ year, month }: YearMonth): { from: Date; to: Date } {
  const from = new Date(Date.UTC(year, month - 1, 1 - PICKER_DAYS_BEFORE));
  const to = new Date(Date.UTC(year, month, PICKER_DAYS_AFTER));
  return { from, to };
}

export type PickerTx = TxFacts & {
  id: string;
  bookingDate: Date;
  /** The entry it is linked to now, if any. */
  entryId: string | null;
};

const cents = (n: number) => Math.round(Math.abs(n) * 100);

/**
 * How well a booking fits an entry: 2 = names it (learned key or label),
 * 1 = the amount fits (income ±10 %, spending to the cent), 0 = neither.
 */
export function fitScore(entry: EntryCandidate, tx: TxFacts): 0 | 1 | 2 {
  if (describes(entry, tx)) return 2;
  if (entry.amount <= 0) return 0;
  const fits =
    entry.section === "INCOME"
      ? Math.abs(entry.amount - tx.amount) <= entry.amount * 0.1
      : cents(entry.amount) === cents(tx.amount);
  return fits ? 1 : 0;
}

export type PickerGroups<T extends PickerTx> = {
  /** Linked to this entry already. */
  linked: T[];
  /** Fit the entry by name or amount, not linked to it yet. Best first. */
  suggested: T[];
  /** Everything else of the right direction, newest first. */
  others: T[];
};

/**
 * Sorts the bookings of the right direction for the picker. A booking that
 * is already this entry's stays on top; the best fits follow (a sender that
 * names the entry before a mere amount match, then nearest to the planned
 * amount, then newest), then the rest by date.
 */
export function groupForPicker<T extends PickerTx>(entry: EntryCandidate, txs: readonly T[]): PickerGroups<T> {
  const right = txs.filter((t) => sameDirection(entry.section, t.amount));
  const newest = (a: T, b: T) => b.bookingDate.getTime() - a.bookingDate.getTime();
  const linked = right.filter((t) => t.entryId === entry.id).sort(newest);
  const rest = right.filter((t) => t.entryId !== entry.id);
  const scored = rest.map((t) => ({ t, score: fitScore(entry, t) }));
  const suggested = scored
    .filter((s) => s.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Math.abs(Math.abs(a.t.amount) - entry.amount) - Math.abs(Math.abs(b.t.amount) - entry.amount) ||
        newest(a.t, b.t),
    )
    .map((s) => s.t);
  const others = scored.filter((s) => s.score === 0).map((s) => s.t).sort(newest);
  return { linked, suggested, others };
}

/**
 * May an entry learn the sender of a booking a person linked to it? Only
 * entries that recur with one sender: income (salary), bills with a due
 * day and Fixkosten. "Woche 2" in Einkäufe must not learn "rewe", or every
 * Rewe booking would go to it.
 */
export function mayLearnByHand(
  entry: Pick<EntryCandidate, "section" | "dueDay" | "matchKey">,
  inFixedColumn: boolean,
): boolean {
  if (entry.matchKey) return false;
  return entry.section === "INCOME" || entry.dueDay !== null || inFixedColumn;
}

/** The one sender key of the linked bookings, or null when they differ or have none. */
export function commonKey(keys: readonly (string | null)[]): string | null {
  const set = new Set(keys);
  if (set.size !== 1) return null;
  return [...set][0] ?? null;
}
