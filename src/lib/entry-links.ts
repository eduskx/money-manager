// Links transactions to the plan entries they pay, and decides which month
// a booking counts for. Server only (Prisma). Pure rules: entry-match.ts.
//
// Runs after every automatic or manual assignment. Safe to run any number
// of times: it only links what is unlinked and drops links that no longer
// fit (the transaction moved to another month or column).

import { Prisma, type PrismaClient } from "@prisma/client";

import {
  mayLearnKey,
  pickEntry,
  type EntryCandidate,
  type YearMonth,
} from "@/lib/entry-match";
import { actualAmount, merchantKey } from "@/lib/transaction-rules";
import { PAYS_NEXT_MONTH } from "@/lib/income-sender";
import { bookLinkedDeposits } from "@/lib/savings-deposits";
import { countsIn } from "@/lib/recurrence";
import { bookingMonth, countingMonth } from "@/lib/salary-month";

type Db = PrismaClient | Prisma.TransactionClient;

export { bookingMonth };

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

/** What countingMonth needs to know about a booking. */
export type CountingTx = {
  bookingDate: Date;
  counterparty: string | null;
  purpose: string | null;
  /** Signed, as stored. */
  amount: number | Prisma.Decimal;
  /** An own bank account here = own transfer: keeps its calendar month. */
  counterpartyIban?: string | null;
};

/**
 * Builds a function that names the month a booking counts for
 * (countingMonth in salary-month.ts): month-end money in that the next
 * month plans as income counts there. A next month that does not exist yet
 * is judged by the Standardplan, so the salary of 30.12. waits for January
 * instead of landing in December. Own transfers (from an own bank account)
 * keep their calendar month: bank/account-roles.ts places them.
 * Money from a sender known to pay the next month counts there without any
 * plan; `planOnly` leaves those senders out.
 */
export async function loadCountingMonth(
  db: Db,
  householdId: string,
  bookingDates: readonly Date[],
  { planOnly = false } = {},
): Promise<(tx: CountingTx) => YearMonth> {
  const wanted = new Map<string, YearMonth>();
  for (const d of bookingDates) {
    const next = bookingMonth(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
    wanted.set(`${next.year}-${next.month}`, next);
  }
  const [months, ownAccounts, senders] =
    wanted.size === 0
      ? [[], [], []]
      : await Promise.all([
          db.month.findMany({
            where: { householdId, OR: [{ isTemplate: true }, ...wanted.values()] },
            select: { isTemplate: true, year: true, month: true, entries: { where: { section: "INCOME" }, select: entrySelect } },
          }),
          db.bankAccount.findMany({
            where: { connection: { householdId }, iban: { not: null } },
            select: { iban: true },
          }),
          planOnly
            ? []
            : db.categoryRule.findMany({
                where: { householdId, ignore: false, section: "INCOME", monthOffset: PAYS_NEXT_MONTH },
                select: { key: true },
              }),
        ]);
  const nextMonthSenders = new Set(senders.map((s) => s.key));
  const ownIbans = new Set(ownAccounts.map((a) => a.iban));
  const template = months.find((m) => m.isTemplate)?.entries.map(candidate) ?? [];
  const byKey = new Map(
    months.filter((m) => !m.isTemplate).map((m) => [`${m.year}-${m.month}`, m.entries.map(candidate)]),
  );
  return (tx) => {
    const amount = Number(tx.amount);
    const booked = bookingMonth(tx.bookingDate);
    if (amount <= 0 || (tx.counterpartyIban && ownIbans.has(tx.counterpartyIban))) return booked;
    const next = bookingMonth(new Date(Date.UTC(booked.year, booked.month, 1)));
    const nextIncome = byKey.get(`${next.year}-${next.month}`) ?? template;
    return countingMonth(
      { key: merchantKey(tx.counterparty, tx.purpose), counterparty: tx.counterparty, purpose: tx.purpose, amount, bookingDate: tx.bookingDate },
      nextIncome,
      nextMonthSenders,
    );
  };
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
      entryManual: true,
    },
    orderBy: [{ bookingDate: "asc" }, { createdAt: "asc" }],
  });

  const monthIds = [...new Set(rows.map((r) => r.monthId!))];
  const entries =
    monthIds.length === 0
      ? []
      : await db.entry.findMany({
          where: { monthId: { in: monthIds } },
          select: { ...entrySelect, monthId: true, repeatMonths: true, dueMonth: true, installmentCount: true, installmentFromYear: true, installmentFromMonth: true, month: { select: { year: true, month: true } } },
        });
  const paid = new Map<string, number>();
  const byPlace = new Map<string, EntryCandidate[]>();
  for (const e of entries) {
    // A fixed cost not due this month takes no booking (it counts 0 here).
    if (e.section === "EXPENSE" && !countsIn(e, { year: e.month.year!, month: e.month.month! })) continue;
    const place = `${e.monthId}|${e.section}|${e.columnId ?? ""}`;
    byPlace.set(place, [...(byPlace.get(place) ?? []), candidate(e)]);
  }

  const idsByEntry = new Map<string, string[]>();
  const unlink: string[] = [];
  const learned = new Map<string, { key: string; label: string; section: EntryCandidate["section"] }>();

  // Links a person chose stay while the booking sits in the entry's place,
  // and they count first: an automatic pick must see that entry as paid.
  const manualIds = new Set<string>();
  for (const r of rows) {
    if (!r.entryManual || !r.entryId) continue;
    const place = `${r.monthId}|${r.section}|${r.columnId ?? ""}`;
    const entry = byPlace.get(place)?.find((e) => e.id === r.entryId);
    if (!entry) continue;
    manualIds.add(r.id);
    paid.set(entry.id, (paid.get(entry.id) ?? 0) + actualAmount(r.section!, Number(r.amount)));
  }

  for (const r of rows) {
    if (manualIds.has(r.id)) continue;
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
    const sure = mayLearnKey(entry, pick.by, r.autoReason === null);
    if (key && !entry.matchKey && sure && !learned.has(entry.id)) {
      entry.matchKey = key;
      learned.set(entry.id, { key, label: entry.label, section: entry.section });
    }
  }

  // A manual link that no longer fits (moved, unassigned, entry gone) is
  // an ordinary row again: the automatic pick above already handled it.
  await db.transaction.updateMany({
    where: { householdId, entryManual: true, id: { notIn: [...manualIds] } },
    data: { entryManual: false },
  });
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
