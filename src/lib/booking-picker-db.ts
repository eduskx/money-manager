// "Umsatz zuweisen" and "herausnehmen" in a budget sheet (Granola
// 2026-12-20): Edu goes back through past months and puts bookings where
// they belong by hand. Callers pass a householdId they have verified.

import { Prisma, Section, TransactionKind } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { loadMerchantNames } from "@/lib/merchant-names";
import { linkEntries, loadCountingMonth } from "@/lib/entry-links";
import { INBOX_WHERE, NOT_OWN_ACCOUNT } from "@/lib/transaction-inbox";
import { merchantKey, transactionTitle } from "@/lib/transaction-rules";
import { isAtTarget, placeLabel, type BookingTarget, type PickerRow } from "@/lib/booking-picker";

const DAY = 86_400_000;

/** A movable booking: not a PayPal-paired bank row, not a split original, not on a savings account. */
const MOVABLE = {
  matchedToId: null,
  splitParts: { none: {} },
  currency: "EUR",
} satisfies Prisma.TransactionWhereInput;

async function realMonth(householdId: string, monthId: string) {
  return prisma.month.findFirst({
    where: { id: monthId, householdId, isTemplate: false },
    select: { id: true, year: true, month: true, columns: { select: { id: true, name: true } } },
  });
}

/**
 * Every booking that counts for the month and is not already at the target:
 * the open ones (inbox), the ones placed elsewhere in this month, and the
 * ignored ones (by hand or before the start point). Null when the month or
 * the column is not the household's.
 */
export async function loadPickerRows(
  householdId: string,
  monthId: string,
  target: BookingTarget,
): Promise<PickerRow[] | null> {
  const month = await realMonth(householdId, monthId);
  if (!month || month.year === null || month.month === null) return null;
  if (target.kind === "column" && !month.columns.some((c) => c.id === target.columnId)) return null;
  const { year, month: m } = month;

  // Money in during the last week of the previous month may count for this one.
  const from = new Date(Date.UTC(year, m - 1, 1) - 7 * DAY);
  const to = new Date(Date.UTC(year, m, 0));
  const select = {
    id: true,
    counterparty: true,
    purpose: true,
    bookingText: true,
    bookingDate: true,
    amount: true,
    counterpartyIban: true,
    customTitle: true,
    ignored: true,
    section: true,
    columnId: true,
    monthId: true,
    column: { select: { name: true } },
  } satisfies Prisma.TransactionSelect;

  const [placed, open, names] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, monthId, ignored: false, section: { not: null }, ...MOVABLE },
      select,
    }),
    prisma.transaction.findMany({
      where: {
        householdId,
        bookingDate: { gte: from, lte: to },
        kind: TransactionKind.PAYMENT,
        ...MOVABLE,
        AND: [NOT_OWN_ACCOUNT, { OR: [INBOX_WHERE, { ignored: true }] }],
      },
      select,
    }),
    loadMerchantNames(householdId),
  ]);

  const counting = await loadCountingMonth(
    prisma,
    householdId,
    open.map((t) => t.bookingDate),
  );
  const openHere = open.filter((t) => {
    const ym = counting(t);
    return ym.year === year && ym.month === m;
  });
  // A row with a month but no column is in the inbox AND in `placed`.
  const seen = new Set<string>();
  const rows: PickerRow[] = [];
  for (const t of [...openHere, ...placed]) {
    if (seen.has(t.id) || isAtTarget(t, target)) continue;
    seen.add(t.id);
    const place = t.ignored ? null : placeLabel(t.section, t.column?.name ?? null);
    const complete = !t.ignored && t.monthId !== null && t.section !== null && (t.section !== "EXPENSE" || t.columnId);
    rows.push({
      id: t.id,
      merchant: t.customTitle ?? transactionTitle(t, names),
      date: t.bookingDate.toISOString().slice(0, 10),
      amount: Number(t.amount),
      group: t.ignored ? "ignored" : complete ? "assigned" : "inbox",
      place: complete ? place : null,
    });
  }
  return rows;
}

function placeData(target: BookingTarget) {
  return target.kind === "column"
    ? { section: Section.EXPENSE, columnId: target.columnId }
    : { section: target.section as Section, columnId: null };
}

/**
 * Puts bookings into the target of the month, as a decision by hand (no
 * rule, no automatic reason, so nothing moves them back). Learns no rule:
 * catching up on old months should not change where new bookings go; the
 * booking sheet's "immer hierhin" does that on purpose. Returns how many
 * moved.
 */
export async function assignBookings(
  householdId: string,
  monthId: string,
  ids: readonly string[],
  target: BookingTarget,
): Promise<number> {
  const month = await realMonth(householdId, monthId);
  if (!month || ids.length === 0) return 0;
  if (target.kind === "column" && !month.columns.some((c) => c.id === target.columnId)) return 0;
  return prisma.$transaction(async (db) => {
    const res = await db.transaction.updateMany({
      where: { id: { in: [...ids] }, householdId, ...MOVABLE, AND: [NOT_OWN_ACCOUNT] },
      data: { ignored: false, monthId, ...placeData(target), ruleId: null, autoReason: null },
    });
    if (res.count > 0) await linkEntries(db, householdId);
    return res.count;
  });
}

/**
 * Takes a booking out of its place: back to "Zu prüfen". With `forgetRule`
 * the rule that sends this merchant to exactly this place goes too, else
 * the next sync would put the booking straight back. Returns false when the
 * booking is not the household's or can't move.
 */
export async function takeOutBooking(
  householdId: string,
  id: string,
  forgetRule: boolean,
): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const t = await db.transaction.findFirst({
      where: { id, householdId, OR: [{ ignored: true }, { section: { not: null } }], ...MOVABLE },
      select: { counterparty: true, purpose: true, ignored: true, section: true, column: { select: { name: true } } },
    });
    if (!t) return false;
    await db.transaction.update({
      where: { id },
      data: { ignored: false, monthId: null, section: null, columnId: null, ruleId: null, autoReason: null, entryId: null, entryManual: false },
    });
    const key = merchantKey(t.counterparty, t.purpose);
    if (forgetRule && key) {
      await db.categoryRule.deleteMany({
        where: {
          householdId,
          key,
          ignore: t.ignored,
          ...(t.ignored
            ? {}
            : t.section === "EXPENSE"
              ? { columnName: t.column?.name ?? "" }
              : { section: t.section }),
        },
      });
    }
    await linkEntries(db, householdId);
    return true;
  });
}
