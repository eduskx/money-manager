// Links transactions to the plan entries they pay, and decides which month
// a booking counts for. Server only (Prisma). Pure rules: entry-match.ts.
//
// Runs after every automatic or manual assignment. Safe to run any number
// of times: it only links what is unlinked and drops links that no longer
// fit (the transaction moved to another month or column).

import { Prisma, type PrismaClient } from "@prisma/client";

import {
  addMonths,
  earlyEntry,
  nextMonth,
  pickEntry,
  type EntryCandidate,
  type TxFacts,
  type YearMonth,
} from "@/lib/entry-match";
import { actualAmount, merchantKey } from "@/lib/transaction-rules";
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

export type CountingTx = TxFacts & { bookingDate: Date };

/**
 * Builds a function that names the month a booking counts for: the month
 * after the booking when it pays an entry of that month early (see
 * EARLY_DAYS), else the booking month. A next month that does not exist
 * yet is judged by the Vorlage, so January's rent booked on 30.12 waits in
 * the inbox for January instead of landing in December.
 */
export async function loadCountingMonth(
  db: Db,
  householdId: string,
  bookingDates: readonly Date[],
): Promise<(tx: CountingTx) => YearMonth> {
  const next = new Map(bookingDates.map((d) => {
    const ym = nextMonth(bookingMonth(d));
    return [ymKey(ym), ym];
  }));
  const months =
    next.size === 0
      ? []
      : await db.month.findMany({
          where: { householdId, OR: [{ isTemplate: true }, ...next.values()] },
          select: { isTemplate: true, year: true, month: true, entries: { where: { dueDay: { not: null } }, select: entrySelect } },
        });
  const template = months.find((m) => m.isTemplate)?.entries.map(candidate) ?? [];
  const byKey = new Map(
    months.filter((m) => !m.isTemplate).map((m) => [`${m.year}-${m.month}`, m.entries.map(candidate)]),
  );

  return (tx) => {
    const booked = bookingMonth(tx.bookingDate);
    const following = nextMonth(booked);
    const entries = byKey.get(ymKey(following)) ?? template;
    return earlyEntry(tx, entries) ? following : booked;
  };
}

/**
 * The month a rule puts a booking in: the rule's offset (salary for the
 * next month, only from the 15th on), else the counting month.
 */
export function ruleMonth(
  monthOffset: number,
  tx: CountingTx,
  countingMonth: (tx: CountingTx) => YearMonth,
): YearMonth {
  if (monthOffset > 0 && tx.bookingDate.getUTCDate() >= OFFSET_FROM_DAY) {
    return addMonths(bookingMonth(tx.bookingDate), monthOffset);
  }
  return countingMonth(tx);
}

/** Offset to learn from a manual income assignment: 1 for "next month", else 0. */
export function learnedOffset(bookingDate: Date, chosen: YearMonth): number {
  return ymKey(nextMonth(bookingMonth(bookingDate))) === ymKey(chosen) ? 1 : 0;
}

/**
 * Drops links that no longer fit, then links every assigned, unlinked
 * transaction of the household to the entry it pays (if one fits). An
 * entry without a key learns the merchant of a booking that was linked by
 * label or assigned by a person or rule; so does the Vorlage entry of the
 * same name, so the next imported month knows it too. Returns how many
 * transactions got linked.
 */
export async function linkEntries(db: Db, householdId: string): Promise<number> {
  const count = await linkTransactions(db, householdId);
  // Reserves with a savings account follow their bank bookings (S4).
  await bookLinkedDeposits(db, householdId);
  return count;
}

async function linkTransactions(db: Db, householdId: string): Promise<number> {
  await db.$executeRaw`
    UPDATE "Transaction" t SET "entryId" = NULL
    FROM "Entry" e
    WHERE t."entryId" = e.id AND t."householdId" = ${householdId}
      AND (t.ignored OR t."monthId" IS DISTINCT FROM e."monthId"
        OR t.section IS DISTINCT FROM e.section OR t."columnId" IS DISTINCT FROM e."columnId")`;

  const rows = await db.transaction.findMany({
    where: {
      householdId,
      entryId: null,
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
    },
    orderBy: [{ bookingDate: "asc" }, { createdAt: "asc" }],
  });
  if (rows.length === 0) return 0;

  const monthIds = [...new Set(rows.map((r) => r.monthId!))];
  const [entries, linked] = await Promise.all([
    db.entry.findMany({ where: { monthId: { in: monthIds } }, select: { ...entrySelect, monthId: true } }),
    db.transaction.groupBy({
      by: ["entryId", "section"],
      where: { householdId, entryId: { not: null }, ignored: false, currency: "EUR", entry: { monthId: { in: monthIds } } },
      _sum: { amount: true },
    }),
  ]);
  const paid = new Map<string, number>();
  for (const l of linked) {
    if (l.entryId && l.section) paid.set(l.entryId, actualAmount(l.section, Number(l._sum.amount ?? 0)));
  }
  const byPlace = new Map<string, EntryCandidate[]>();
  for (const e of entries) {
    const place = `${e.monthId}|${e.section}|${e.columnId ?? ""}`;
    byPlace.set(place, [...(byPlace.get(place) ?? []), candidate(e)]);
  }

  const idsByEntry = new Map<string, string[]>();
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
    if (!pick) continue;
    const { entry } = pick;
    idsByEntry.set(entry.id, [...(idsByEntry.get(entry.id) ?? []), r.id]);
    paid.set(entry.id, (paid.get(entry.id) ?? 0) + actualAmount(r.section!, amount));
    // An amount guess of the plan step is not sure enough to learn from.
    const sure = pick.by === "label" || (pick.by === "amount" && r.autoReason === null);
    if (key && !entry.matchKey && sure && !learned.has(entry.id)) {
      entry.matchKey = key;
      learned.set(entry.id, { key, label: entry.label, section: entry.section });
    }
  }

  let count = 0;
  for (const [entryId, ids] of idsByEntry) {
    const res = await db.transaction.updateMany({
      where: { id: { in: ids }, householdId, entryId: null },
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
