// Links transactions to the plan entries they pay, and decides which month
// a booking counts for. Server only (Prisma). Pure rules: entry-match.ts.
//
// Runs after every automatic or manual assignment. Safe to run any number
// of times: it only links what is unlinked and drops links that no longer
// fit (the transaction moved to another month or column).

import { Prisma, Section, type PrismaClient } from "@prisma/client";

import {
  addMonths,
  earlyEntry,
  isEarlyIncome,
  isEarlyReserve,
  namedMonth,
  nextMonth,
  pickEntry,
  type EntryCandidate,
  type TxFacts,
  type YearMonth,
} from "@/lib/entry-match";
import { actualAmount, merchantKey } from "@/lib/transaction-rules";
import { isBeforeStart } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { bookLinkedDeposits } from "@/lib/savings-deposits";

type Db = PrismaClient | Prisma.TransactionClient;

/** Salary moved to the next month only when it arrives in the second half. */
const OFFSET_FROM_DAY = 15;

const ymKey = ({ year, month }: YearMonth) => `${year}-${month}`;

export function bookingMonth(date: Date): YearMonth {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

const entrySelect = {
  id: true,
  section: true,
  columnId: true,
  label: true,
  amount: true,
  dueDay: true,
  matchKey: true,
} satisfies Prisma.EntrySelect;

type EntryRow = Prisma.EntryGetPayload<{ select: typeof entrySelect }>;

function candidate(e: EntryRow): EntryCandidate {
  return { ...e, amount: Number(e.amount) };
}

export type CountingTx = TxFacts & {
  bookingDate: Date;
  /** Left out of its own month's income. */
  id?: string;
  /** A transfer to or from the own savings account: its purpose was written by the person. */
  ownTransfer?: boolean;
};

/** What a month offers to decide where a booking counts. */
export type CountingPlan = {
  /** Entries of the month after the booking (or the Vorlage): due-day entries and income. */
  next: readonly EntryCandidate[];
  /** Income entries of the booking month; empty when that month does not exist. */
  bookingIncome: readonly EntryCandidate[];
  /** Rücklage entries of the booking month; empty when that month does not exist. */
  bookingReserves: readonly EntryCandidate[];
  /** Income already counted in the booking month. */
  otherIncome: readonly (TxFacts & { id: string })[];
};

/**
 * The month a booking counts for, from its plan context: the next month
 * when it pays a due-day entry of that month early (rent on 30.12) or is
 * month-end income that month plans (salary on the 30th), else the booking
 * month. Pure: recountIncome feeds it its own running state.
 */
export function countsFor(tx: CountingTx, plan: CountingPlan): YearMonth {
  const booked = bookingMonth(tx.bookingDate);
  // "Puffer 2 Oktober" on 29.10 is October's, whatever the next month plans.
  const named = tx.ownTransfer ? namedMonth(tx.purpose, tx.bookingDate) : null;
  if (named) return named;
  if (earlyEntry(tx, plan.next)) return nextMonth(booked);
  if (tx.ownTransfer && isEarlyReserve(tx, plan.next, plan.bookingReserves)) return nextMonth(booked);
  const others = plan.otherIncome.filter((o) => o.id !== tx.id);
  return isEarlyIncome(tx, plan.next, plan.bookingIncome, others) ? nextMonth(booked) : booked;
}

export const countingEntryWhere = {
  OR: [{ dueDay: { not: null } }, { section: { in: [Section.INCOME, Section.RUECKLAGE] } }],
} satisfies Prisma.EntryWhereInput;

/**
 * Builds a function that names the month a booking counts for (countsFor).
 * A next month that does not exist yet is judged by the Vorlage, so
 * January's rent booked on 30.12 waits in the inbox for January instead of
 * landing in December.
 */
export async function loadCountingMonth(
  db: Db,
  householdId: string,
  bookingDates: readonly Date[],
): Promise<(tx: CountingTx) => YearMonth> {
  const wanted = new Map<string, YearMonth>();
  for (const d of bookingDates) {
    for (const ym of [bookingMonth(d), nextMonth(bookingMonth(d))]) wanted.set(ymKey(ym), ym);
  }
  const months =
    wanted.size === 0
      ? []
      : await db.month.findMany({
          where: { householdId, OR: [{ isTemplate: true }, ...wanted.values()] },
          select: {
            id: true,
            isTemplate: true,
            year: true,
            month: true,
            entries: { where: countingEntryWhere, select: entrySelect },
          },
        });
  const real = months.filter((m) => !m.isTemplate);
  const income =
    real.length === 0
      ? []
      : await db.transaction.findMany({
          where: { householdId, ignored: false, section: Section.INCOME, monthId: { in: real.map((m) => m.id) } },
          select: { id: true, monthId: true, counterparty: true, purpose: true, amount: true },
        });
  const template = months.find((m) => m.isTemplate)?.entries.map(candidate) ?? [];
  const byKey = new Map(real.map((m) => [`${m.year}-${m.month}`, m]));
  const start = await loadBudgetStart(db, householdId);

  return (tx) => {
    // A month before the start point is history: it waits for nothing.
    const bookedIn = bookingMonth(tx.bookingDate);
    const booked = isBeforeStart(bookedIn, start) ? undefined : byKey.get(ymKey(bookedIn));
    const following = byKey.get(ymKey(nextMonth(bookingMonth(tx.bookingDate))));
    return countsFor(tx, {
      next: following ? following.entries.map(candidate) : template,
      bookingIncome: booked ? booked.entries.filter((e) => e.section === Section.INCOME).map(candidate) : [],
      bookingReserves: booked ? booked.entries.filter((e) => e.section === Section.RUECKLAGE).map(candidate) : [],
      otherIncome: booked ? income.filter((t) => t.monthId === booked.id).map(incomeFacts) : [],
    });
  };
}

function incomeFacts(t: { id: string; counterparty: string | null; purpose: string | null; amount: Prisma.Decimal }) {
  return { id: t.id, key: merchantKey(t.counterparty, t.purpose), counterparty: t.counterparty, purpose: t.purpose, amount: Number(t.amount) };
}

/**
 * The month a rule puts a booking in: the rule's offset (salary for the
 * next month, only from the 15th on; −1 = always the booking month, learned
 * when someone kept month-end income in its month), else the counting month.
 */
export function ruleMonth(
  monthOffset: number,
  tx: CountingTx,
  countingMonth: (tx: CountingTx) => YearMonth,
): YearMonth {
  if (monthOffset < 0) return bookingMonth(tx.bookingDate);
  if (monthOffset > 0 && tx.bookingDate.getUTCDate() >= OFFSET_FROM_DAY) {
    return addMonths(bookingMonth(tx.bookingDate), monthOffset);
  }
  return countingMonth(tx);
}

/**
 * Offset to learn from a manual income assignment: 1 for "next month", −1
 * for keeping it in its booking month although it would count for the next
 * (paid on the 28th for the same month), else 0.
 */
export function learnedOffset(bookingDate: Date, chosen: YearMonth, counting: YearMonth): number {
  const booked = bookingMonth(bookingDate);
  if (ymKey(nextMonth(booked)) === ymKey(chosen)) return 1;
  if (ymKey(booked) === ymKey(chosen) && ymKey(counting) !== ymKey(booked)) return -1;
  return 0;
}

/**
 * Links every assigned transaction of the household to the entry it pays
 * (if one fits), afresh each time, oldest booking first, and drops links
 * that no longer fit. An
 * entry without a key learns the merchant of a booking that was linked by
 * label or assigned by a person or rule; so does the Vorlage entry of the
 * same name, so the next imported month knows it too. Returns how many
 * links changed.
 */
export async function linkEntries(db: Db, householdId: string): Promise<number> {
  const count = await linkTransactions(db, householdId);
  // Reserves with a savings account follow their bank bookings (S4).
  await bookLinkedDeposits(db, householdId);
  return count;
}

async function linkTransactions(db: Db, householdId: string): Promise<number> {
  // Every assigned booking is linked afresh, oldest first: a link chosen
  // under older rules (or before an earlier booking arrived) must not stick.
  const rows = await db.transaction.findMany({
    where: {
      householdId,
      ignored: false,
      currency: "EUR",
      monthId: { not: null },
      section: { not: null },
    },
    select: {
      id: true,
      monthId: true,
      section: true,
      columnId: true,
      counterparty: true,
      purpose: true,
      amount: true,
      autoReason: true,
      entryId: true,
    },
    orderBy: [{ bookingDate: "asc" }, { createdAt: "asc" }],
  });

  const monthIds = [...new Set(rows.map((r) => r.monthId!))];
  const entries =
    monthIds.length === 0
      ? []
      : await db.entry.findMany({ where: { monthId: { in: monthIds } }, select: { ...entrySelect, monthId: true } });
  const paid = new Map<string, number>();
  const byPlace = new Map<string, EntryCandidate[]>();
  for (const e of entries) {
    const place = `${e.monthId}|${e.section}|${e.columnId ?? ""}`;
    byPlace.set(place, [...(byPlace.get(place) ?? []), candidate(e)]);
  }

  const idsByEntry = new Map<string, string[]>();
  const unlink: string[] = [];
  const learned = new Map<string, { key: string; label: string; section: EntryCandidate["section"] }>();
  for (const r of rows) {
    const place = `${r.monthId}|${r.section}|${r.columnId ?? ""}`;
    const key = merchantKey(r.counterparty, r.purpose);
    const amount = Number(r.amount);
    const pick = pickEntry(
      { key, counterparty: r.counterparty, purpose: r.purpose, amount },
      byPlace.get(place) ?? [],
      paid,
    );
    if (!pick) {
      if (r.entryId) unlink.push(r.id);
      continue;
    }
    const { entry } = pick;
    paid.set(entry.id, (paid.get(entry.id) ?? 0) + actualAmount(r.section!, amount));
    if (r.entryId !== entry.id) idsByEntry.set(entry.id, [...(idsByEntry.get(entry.id) ?? []), r.id]);
    // An amount guess of the plan step is not sure enough to learn from.
    const sure = pick.by === "label" || (pick.by === "amount" && r.autoReason === null);
    if (key && !entry.matchKey && sure && !learned.has(entry.id)) {
      entry.matchKey = key;
      learned.set(entry.id, { key, label: entry.label, section: entry.section });
    }
  }

  // Links of rows that left the assigned set (ignored, moved to the inbox).
  await db.transaction.updateMany({
    where: {
      householdId,
      entryId: { not: null },
      OR: [{ id: { in: unlink } }, { ignored: true }, { monthId: null }, { section: null }, { currency: { not: "EUR" } }],
    },
    data: { entryId: null },
  });

  let count = 0;
  for (const [entryId, ids] of idsByEntry) {
    const res = await db.transaction.updateMany({
      where: { id: { in: ids }, householdId },
      data: { entryId },
    });
    count += res.count;
  }
  for (const [entryId, { key, label, section }] of learned) {
    await db.entry.updateMany({ where: { id: entryId, matchKey: null }, data: { matchKey: key } });
    await db.entry.updateMany({
      where: {
        matchKey: null,
        section,
        label: { equals: label, mode: "insensitive" },
        month: { householdId, isTemplate: true },
      },
      data: { matchKey: key },
    });
  }
  return count;
}
