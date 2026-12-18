// Which plan entry a transaction pays, and which month a booking counts
// for. Client-safe: no Prisma.
//
// The plan (entries) says what should happen in a month; transactions say
// what did. Linking them answers "is the rent paid yet?". The database side
// lives in src/lib/entry-links.ts.

import { labelMatches } from "@/lib/auto-categorize";
import { normalizeMerchant, type AssignSection } from "@/lib/transaction-rules";

/**
 * A booking up to this many days before an entry's due date in the NEXT
 * month counts for that month: rent due on the 1st, booked on 30.12, is
 * January's rent.
 */
export const EARLY_DAYS = 5;

/** Amounts below this are too common to link an entry by amount alone. */
const MIN_AMOUNT_LINK = 10;
/** Income amounts vary a little (salary): ±10 % of the planned income. */
const INCOME_TOLERANCE = 0.1;
/** Income below this is too common to move into another month by amount alone. */
const MIN_INCOME_MOVE = 300;

const DAY_MS = 24 * 60 * 60 * 1000;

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

/**
 * Is a booking early payment for an entry due in the month after the
 * booking month? True when the due date is 1 to EARLY_DAYS days later.
 */
export function isEarlyFor(bookingDate: Date, dueDay: number): boolean {
  const booked: YearMonth = { year: bookingDate.getUTCFullYear(), month: bookingDate.getUTCMonth() + 1 };
  const days = (dueDate(nextMonth(booked), dueDay).getTime() - utcDay(bookingDate)) / DAY_MS;
  return days >= 1 && days <= EARLY_DAYS;
}

function words(text: string | null): string[] {
  return normalizeMerchant(text ?? "", Infinity)?.split(" ") ?? [];
}

/** Does the entry describe this transaction (learned key, else its label)? */
export function describes(entry: EntryCandidate, tx: TxFacts): boolean {
  if (entry.matchKey) return tx.key === entry.matchKey;
  return labelMatches(entry.label, [...words(tx.counterparty), ...words(tx.purpose)]);
}

/** Money in pays income entries, money out everything else. */
function sameDirection(entry: EntryCandidate, tx: TxFacts): boolean {
  return tx.amount > 0 ? entry.section === "INCOME" : entry.section !== "INCOME";
}

/**
 * The entry of the next month this booking pays early, or null. Only
 * entries with a due day, and only by key or label (an amount alone is too
 * weak to move a booking into another month).
 */
export function earlyEntry(
  tx: TxFacts & { bookingDate: Date },
  nextMonthEntries: readonly EntryCandidate[],
): EntryCandidate | null {
  if (tx.amount === 0) return null;
  const hits = nextMonthEntries.filter(
    (e) => e.dueDay !== null && sameDirection(e, tx) && describes(e, tx) && isEarlyFor(tx.bookingDate, e.dueDay),
  );
  return hits[0] ?? null;
}

/** Days from a booking to the 1st of the next month: 1 on the last day. */
export function daysToNextMonth(bookingDate: Date): number {
  const first = Date.UTC(bookingDate.getUTCFullYear(), bookingDate.getUTCMonth() + 1, 1);
  return (first - utcDay(bookingDate)) / DAY_MS;
}

/**
 * Is this money in what an income entry plans? By learned key or label, else
 * by amount (±10 %, from 300 €): a salary rarely names itself "Gehalt".
 */
export function incomeFits(entry: EntryCandidate, tx: TxFacts): boolean {
  if (entry.section !== "INCOME" || tx.amount <= 0) return false;
  if (describes(entry, tx)) return true;
  return (
    !entry.matchKey &&
    tx.amount >= MIN_INCOME_MOVE &&
    Math.abs(entry.amount - tx.amount) <= entry.amount * INCOME_TOLERANCE
  );
}

/**
 * Income in the last EARLY_DAYS days of a month that the NEXT month plans
 * counts for the next month: a salary paid on the 30th pays next month's
 * life (Edu, 2026-12-18). Not when the booking month still waits for it,
 * i.e. it has a fitting income entry that the other money in of that month
 * does not cover yet (someone paid on the 28th for the same month).
 *
 * `otherIncome` = the income already counted in the booking month, without
 * this booking.
 */
export function isEarlyIncome(
  tx: TxFacts & { bookingDate: Date },
  nextMonthEntries: readonly EntryCandidate[],
  bookingMonthEntries: readonly EntryCandidate[],
  otherIncome: readonly TxFacts[],
): boolean {
  if (tx.amount <= 0) return false;
  const days = daysToNextMonth(tx.bookingDate);
  if (days < 1 || days > EARLY_DAYS) return false;
  if (!nextMonthEntries.some((e) => incomeFits(e, tx))) return false;
  return bookingMonthEntries
    .filter((e) => incomeFits(e, tx))
    .every((e) => {
      const covered = otherIncome.filter((o) => incomeFits(e, o)).reduce((sum, o) => sum + o.amount, 0);
      return covered >= e.amount * (1 - INCOME_TOLERANCE);
    });
}

const MONTH_NAMES: Readonly<Record<string, number>> = {
  januar: 1, februar: 2, marz: 3, maerz: 3, april: 4, mai: 5, juni: 6,
  juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12,
};

/**
 * The month a purpose text names in words ("Puffer 2 Oktober"), if it is
 * the booking month or, in its last EARLY_DAYS days, the next one. Null
 * when it names none, several, or another month. Numbers ("10/2026") are
 * left out on purpose: a payslip names the month worked, not the month the
 * money is for.
 */
export function namedMonth(purpose: string | null, bookingDate: Date): YearMonth | null {
  const named = new Set(words(purpose).flatMap((w) => (MONTH_NAMES[w] ? [MONTH_NAMES[w]] : [])));
  if (named.size !== 1) return null;
  const [month] = named;
  const booked: YearMonth = { year: bookingDate.getUTCFullYear(), month: bookingDate.getUTCMonth() + 1 };
  if (month === booked.month) return booked;
  const next = nextMonth(booked);
  const days = daysToNextMonth(bookingDate);
  return month === next.month && days >= 1 && days <= EARLY_DAYS ? next : null;
}

/**
 * Money sent to the own savings account in the last EARLY_DAYS days of a
 * month for a Rücklage the NEXT month plans (by key or label) counts for
 * the next month: "Weihnachten" sent on 30.10 is November's reserve. Not
 * when the booking month plans that reserve itself.
 */
export function isEarlyReserve(
  tx: TxFacts & { bookingDate: Date },
  nextMonthEntries: readonly EntryCandidate[],
  bookingMonthEntries: readonly EntryCandidate[],
): boolean {
  if (tx.amount >= 0) return false;
  const days = daysToNextMonth(tx.bookingDate);
  if (days < 1 || days > EARLY_DAYS) return false;
  const fits = (e: EntryCandidate) => e.section === "RUECKLAGE" && describes(e, tx);
  return nextMonthEntries.some(fits) && !bookingMonthEntries.some(fits);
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
    if (byKey.some(isOpen)) return { entry: firstOpen(byKey), by: "key" };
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
  const byLabel = pool.filter((e) => !e.matchKey && labelMatches(e.label, text));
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
