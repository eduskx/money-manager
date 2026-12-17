// Savings accounts as a list of movements, and the link from plan reserves
// (Entry, section RUECKLAGE) to an account (simplify S4).
//
// Storage is unchanged: a deposit is a TagesgeldEntry in the account's
// EINNAHMEN block, a withdrawal one in its AUSGABEN block. A deposit that
// came from a reserve points to it via `sourceEntryId` (unique: one deposit
// per reserve and month). How a reserve becomes a deposit (Edu's pick A):
//   - a tap on "Eingezahlt" on the account page (confirmBudgetDeposit), or
//   - by itself when a bank booking is linked to the reserve (linkEntries ->
//     bookLinkedDeposits). Those carry `fromBank` and follow the link: the
//     amount is what the bank shows, and they go when the link goes.

import { Prisma, Section, TagesgeldKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { actualAmount } from "@/lib/transaction-rules";
import {
  dayInBerlin,
  depositDate,
  pendingReserves,
  type Movement,
  type MovementDirection,
  type Reserve,
} from "@/lib/savings-movements";
import { yearMonthInBerlin } from "@/lib/savings-types";

type Db = PrismaClient | Prisma.TransactionClient;

const KIND: Record<MovementDirection, TagesgeldKind> = {
  in: TagesgeldKind.EINNAHMEN,
  out: TagesgeldKind.AUSGABEN,
};

const NAME: Record<MovementDirection, string> = { in: "Einnahmen", out: "Ausgaben" };

/** Date column value for "YYYY-MM-DD" (a DATE column, so UTC midnight). */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function dateToDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

/** The block a movement of this direction lives in; created when missing. */
export async function movementBlockId(db: Db, accountId: string, direction: MovementDirection): Promise<string> {
  const kind = KIND[direction];
  const found = await db.tagesgeldBlock.findFirst({
    where: { accountId, kind },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (found) return found.id;
  const created = await db.tagesgeldBlock.create({
    data: { accountId, kind, name: NAME[direction], position: direction === "in" ? 0 : 1 },
    select: { id: true },
  });
  return created.id;
}

/** Every deposit and withdrawal of an account, signed. */
export async function loadMovements(accountId: string): Promise<Movement[]> {
  const rows = await prisma.tagesgeldEntry.findMany({
    where: { block: { accountId, kind: { in: [TagesgeldKind.EINNAHMEN, TagesgeldKind.AUSGABEN] } } },
    select: {
      id: true,
      label: true,
      amount: true,
      formula: true,
      date: true,
      year: true,
      createdAt: true,
      sourceEntryId: true,
      fromBank: true,
      block: { select: { kind: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    amount: (r.block.kind === TagesgeldKind.EINNAHMEN ? 1 : -1) * Number(r.amount),
    formula: r.formula,
    date: dateToDay(r.date),
    year: r.year,
    createdAt: r.createdAt,
    fromBudget: r.sourceEntryId !== null,
    fromBank: r.fromBank,
  }));
}

/** Reserves of this and last month that point to the account and wait for a tap. */
export async function loadPendingReserves(accountId: string, now: Date = new Date()): Promise<Reserve[]> {
  const today = yearMonthInBerlin(now);
  const prev = today.month === 1 ? { year: today.year - 1, month: 12 } : { year: today.year, month: today.month - 1 };
  const rows = await prisma.entry.findMany({
    where: {
      section: Section.RUECKLAGE,
      savingsAccountId: accountId,
      month: { isTemplate: false, OR: [today, prev] },
    },
    select: {
      id: true,
      label: true,
      amount: true,
      month: { select: { year: true, month: true } },
      savingsDeposit: { select: { id: true } },
    },
  });
  return pendingReserves(
    rows.map((r) => ({
      entryId: r.id,
      label: r.label,
      amount: Number(r.amount),
      year: r.month.year ?? 0,
      month: r.month.month ?? 0,
      deposited: r.savingsDeposit !== null,
    })),
    today,
  );
}

/** Planned reserves per month that go to the account (from the newest month). */
export async function loadPlannedPerMonth(accountId: string): Promise<number> {
  const newest = await prisma.entry.findFirst({
    where: { section: Section.RUECKLAGE, savingsAccountId: accountId, month: { isTemplate: false } },
    orderBy: [{ month: { year: "desc" } }, { month: { month: "desc" } }],
    select: { monthId: true },
  });
  if (!newest) return 0;
  const sum = await prisma.entry.aggregate({
    where: { section: Section.RUECKLAGE, savingsAccountId: accountId, monthId: newest.monthId },
    _sum: { amount: true },
  });
  return Number(sum._sum.amount ?? 0);
}

/**
 * Books a reserve as a deposit on its account ("Eingezahlt"). The reserve
 * must belong to `householdId` and point to an account of it. Does nothing
 * when it was booked already (unique sourceEntryId). Returns whether it booked.
 */
export async function bookReserve(
  db: Db,
  householdId: string,
  entryId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const entry = await db.entry.findFirst({
    where: {
      id: entryId,
      section: Section.RUECKLAGE,
      month: { householdId, isTemplate: false },
      savingsAccount: { householdId },
      savingsDeposit: null,
    },
    select: { id: true, label: true, amount: true, savingsAccountId: true, month: { select: { year: true, month: true } } },
  });
  if (!entry?.savingsAccountId || entry.month.year === null || entry.month.month === null) return false;
  if (Number(entry.amount) <= 0) return false;

  const day = depositDate({ year: entry.month.year, month: entry.month.month }, dayInBerlin(now));
  const blockId = await movementBlockId(db, entry.savingsAccountId, "in");
  const res = await db.tagesgeldEntry.createMany({
    data: [
      {
        blockId,
        label: entry.label,
        amount: entry.amount,
        year: Number(day.slice(0, 4)),
        date: dayToDate(day),
        sourceEntryId: entry.id,
      },
    ],
    skipDuplicates: true,
  });
  return res.count > 0;
}

/**
 * Bank bookings linked to a reserve with an account become (or update) its
 * deposit: amount = what the bank shows, day = the newest booking. A deposit
 * the app booked from the bank goes again when no booking is linked any more.
 * A deposit confirmed by a tap is never touched.
 */
export async function bookLinkedDeposits(db: Db, householdId: string): Promise<void> {
  const reserves = await db.entry.findMany({
    where: {
      section: Section.RUECKLAGE,
      savingsAccountId: { not: null },
      savingsAccount: { householdId },
      month: { householdId, isTemplate: false },
      OR: [{ transactions: { some: {} } }, { savingsDeposit: { fromBank: true } }],
    },
    select: {
      id: true,
      label: true,
      savingsAccountId: true,
      savingsDeposit: { select: { id: true, fromBank: true, amount: true, date: true } },
      transactions: {
        where: { ignored: false, currency: "EUR" },
        select: { amount: true, bookingDate: true },
      },
    },
  });

  for (const r of reserves) {
    const deposit = r.savingsDeposit;
    if (deposit && !deposit.fromBank) continue; // a person said "Eingezahlt"
    const paid = r.transactions.reduce((sum, t) => sum + actualAmount(Section.RUECKLAGE, Number(t.amount)), 0);
    const amount = Math.round(paid * 100) / 100;

    if (amount <= 0) {
      if (deposit) await db.tagesgeldEntry.deleteMany({ where: { id: deposit.id, fromBank: true } });
      continue;
    }
    const newest = r.transactions.reduce((d, t) => (t.bookingDate > d ? t.bookingDate : d), r.transactions[0].bookingDate);
    const day = dateToDay(newest)!;
    const data = { amount: new Prisma.Decimal(amount.toFixed(2)), date: dayToDate(day), year: Number(day.slice(0, 4)) };

    if (deposit) {
      if (Number(deposit.amount) !== amount || dateToDay(deposit.date) !== day) {
        await db.tagesgeldEntry.updateMany({ where: { id: deposit.id, fromBank: true }, data });
      }
      continue;
    }
    const blockId = await movementBlockId(db, r.savingsAccountId!, "in");
    await db.tagesgeldEntry.createMany({
      data: [{ blockId, label: r.label, sourceEntryId: r.id, fromBank: true, ...data }],
      skipDuplicates: true,
    });
  }
}
