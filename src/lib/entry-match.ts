// Which plan entry a transaction pays, and which month a booking counts
// for. Client-safe: no Prisma.
//
// The plan (entries) says what should happen in a month; transactions say
// what did. Linking them answers "is the rent paid yet?". The database side
// lives in src/lib/entry-links.ts.

import { labelMatches } from "@/lib/auto-categorize";
import { normalizeMerchant, type AssignSection } from "@/lib/transaction-rules";

/** Amounts below this are too common to link an entry by amount alone. */
const MIN_AMOUNT_LINK = 10;
/** Income amounts vary a little (salary): ±10 % of the planned income. */
const INCOME_TOLERANCE = 0.1;

export type YearMonth = { year: number; month: number };

/** A plan entry as the matching needs it. */
export type EntryCandidate = {
  id: string;
  section: AssignSection;
  columnId: string | null;
  label: string;
  /** Planned amount, positive. */
  amount: number;
  dueDay: number | null;
  matchKey: string | null;
};

/** What the matching knows about a transaction. */
export type TxFacts = {
  /** merchantKey() of the transaction, or null. */
  key: string | null;
  counterparty: string | null;
  purpose: string | null;
  /** Signed: negative = money out. */
  amount: number;
};

export function nextMonth({ year, month }: YearMonth): YearMonth {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** Adds `offset` months (0 or more). */
export function addMonths(ym: YearMonth, offset: number): YearMonth {
  let result = ym;
  for (let i = 0; i < offset; i++) result = nextMonth(result);
  return result;
}

/** The due date of `dueDay` in a month (UTC midnight), clamped: 31 → 28.02. */
export function dueDate({ year, month }: YearMonth, dueDay: number): Date {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1, Math.min(dueDay, lastDay)));
}

/** UTC midnight of a date. Booking dates are stored as dates (UTC midnight). */
function utcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function words(text: string | null): string[] {
  return normalizeMerchant(text ?? "", Infinity)?.split(" ") ?? [];
}

/** Does the entry describe this transaction (learned key, else its label)? */
export function describes(entry: Pick<EntryCandidate, "label" | "matchKey">, tx: TxFacts): boolean {
  if (entry.matchKey) return tx.key === entry.matchKey;
  return labelMatches(entry.label, [...words(tx.counterparty), ...words(tx.purpose)]);
}

/** Money in pays income entries, money out everything else. */
function sameDirection(entry: EntryCandidate, tx: TxFacts): boolean {
  return tx.amount > 0 ? entry.section === "INCOME" : entry.section !== "INCOME";
}

const cents = (n: number) => Math.round(Math.abs(n) * 100);

export type EntryPick = { entry: EntryCandidate; by: "key" | "label" | "amount" };

/**
 * The entry a transaction pays, among the entries of its month, section and
 * column (the caller filters those). Order: learned key, then label, then
 * the one entry with exactly this amount (from 10 €; income ±10 %). Among several, the
 * first one still open wins, so two "Miete" payments fill two entries. When
 * every entry of the merchant is paid, an open entry that names or fits the
 * booking wins over overpaying the merchant's entry.
 * `paid` = what is already linked to each entry (positive).
 */
export function pickEntry(
  tx: TxFacts,
  entries: readonly EntryCandidate[],
  paid: ReadonlyMap<string, number>,
): EntryPick | null {
  const pool = entries.filter((e) => sameDirection(e, tx));
  if (pool.length === 0 || tx.amount === 0) return null;
  const isOpen = (e: EntryCandidate) => (paid.get(e.id) ?? 0) < e.amount - 0.005;
  const firstOpen = (list: EntryCandidate[]) => list.find(isOpen) ?? list[0];

  const byKey = tx.key ? pool.filter((e) => e.matchKey === tx.key) : [];
  if (byKey.length > 0) {
    const keyed = firstOpen(byKey);
    // A merchant's entry must not swallow a booking that another open entry
    // names or matches to the cent ("Woche 1" 104,26 € next to "Rewe"
    // 42,07 €, both paid at Rewe), unless the keyed entry fits it exactly too.
    if (isOpen(keyed) && cents(keyed.amount) !== cents(tx.amount)) {
      const others = pool.filter((e) => !byKey.includes(e) && isOpen(e));
      const exact = exactAmountMatches(tx, others);
      if (exact.length === 1) return { entry: exact[0], by: "amount" };
    }
    if (byKey.some(isOpen)) return { entry: keyed, by: "key" };
    // Every entry of this merchant is paid: a second booking from the same
    // sender is often another entry (the employer's expense refund next to
    // the salary, money back from the Tagesgeld for "Weihnachten" next to
    // the "Puffer"). An open entry that names or fits it wins.
    const other = byTextOrAmount(tx, pool.filter((e) => !byKey.includes(e) && isOpen(e)));
    return other ?? { entry: byKey[0], by: "key" };
  }
  return byTextOrAmount(tx, pool, firstOpen);
}

/** Label first (an entry that learned another merchant is not this one), then the one exact amount. */
function byTextOrAmount(
  tx: TxFacts,
  pool: readonly EntryCandidate[],
  choose: (list: EntryCandidate[]) => EntryCandidate = (list) => list[0],
): EntryPick | null {
  const text = [...words(tx.counterparty), ...words(tx.purpose)];
  // An entry that learned another merchant still counts when its own name
  // is in the booking: a key learned by mistake ("dm" that once learned
  // "amazon payments") must not keep the real dm booking away from it.
  const byLabel = pool.filter((e) => (!e.matchKey || e.matchKey !== tx.key) && labelMatches(e.label, text));
  if (byLabel.length > 0) return { entry: choose(byLabel), by: "label" };

  if (Math.abs(tx.amount) < MIN_AMOUNT_LINK) return null;
  // Income varies a little (salary): ±10 %. Spending must match exactly.
  const fits = (e: EntryCandidate) =>
    tx.amount > 0
      ? Math.abs(e.amount - tx.amount) <= e.amount * INCOME_TOLERANCE
      : cents(e.amount) === cents(tx.amount);
  const byAmount = pool.filter((e) => !e.matchKey && fits(e));
  return byAmount.length === 1 ? { entry: byAmount[0], by: "amount" } : null;
}

/** Unkeyed spending entries with exactly this amount (from 10 €). Never income. */
function exactAmountMatches(tx: TxFacts, pool: readonly EntryCandidate[]): EntryCandidate[] {
  if (tx.amount > 0 || Math.abs(tx.amount) < MIN_AMOUNT_LINK) return [];
  return pool.filter((e) => !e.matchKey && cents(e.amount) === cents(tx.amount));
}

/**
 * May an entry learn the merchant of a booking it was linked to? A name
 * match is sure. An amount match only for bills (a due day) and income: a
 * one-off "dm" 25,45 € that happens to equal an Amazon order must not learn
 * "amazon" and then attract every Amazon booking.
 */
export function mayLearnKey(entry: EntryCandidate, by: EntryPick["by"], manual: boolean): boolean {
  if (by === "label") return true;
  return by === "amount" && manual && (entry.section === "INCOME" || entry.dueDay !== null);
}

export type EntryStatus = "paid" | "partial" | "open" | "overdue";

/**
 * Status of a plan entry in a real month. Paid once the linked money
 * reaches the planned amount (a cent of rounding is fine). Overdue when its
 * due date has passed and it is not paid; without a due day never (a
 * "Lebensmittel" budget is not a bill). `today` carries the local calendar
 * date in its UTC fields, like booking dates.
 */
export function entryStatus(
  entry: { amount: number; dueDay: number | null },
  paidAmount: number,
  month: YearMonth,
  today: Date,
): EntryStatus {
  if (entry.amount <= 0 || paidAmount >= entry.amount - 0.005) return "paid";
  const due = entry.dueDay !== null ? dueDate(month, entry.dueDay) : null;
  if (due && utcDay(today) > due.getTime()) return "overdue";
  return paidAmount > 0 ? "partial" : "open";
}

/** What is still to pay of an entry (never negative). */
export function openAmount(entry: { amount: number }, paidAmount: number): number {
  return Math.max(0, Math.round((entry.amount - paidAmount) * 100) / 100);
}

/**
 * What an entry counts as paid: the linked money, or its full amount once it
 * was ticked by hand (the booking came, but under another name).
 */
export function effectivePaid(amount: number, linked: number, markedPaid: boolean): number {
  return markedPaid ? Math.max(linked, amount) : linked;
}
