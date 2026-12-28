// "Umsatz zuweisen" and "herausnehmen" in a budget sheet (Granola
// 2026-12-20): Edu goes back through past months and puts bookings where
// they belong by hand. Callers pass a householdId they have verified.

import { Prisma, Section, TransactionKind } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { loadMerchantNames } from "@/lib/merchant-names";
import { linkEntries, loadCountingMonth } from "@/lib/entry-links";
import { rememberIncomeMonth } from "@/lib/income-sender";
import { INBOX_WHERE, NOT_OWN_ACCOUNT } from "@/lib/transaction-inbox";
import { merchantKey, transactionTitle } from "@/lib/transaction-rules";
import {
  isAtTarget,
  MONTH_OFFSETS,
  neighbourMonth,
  placeLabel,
  type BookingTarget,
  type MonthOffset,
  type PickerRow,
} from "@/lib/booking-picker";
import { loadSectionLabels } from "@/lib/section-labels-db";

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
 * Every booking that counts for the month, the one before or the one after
 * and is not already at the target: the open ones (inbox), the ones placed
 * elsewhere, and the ignored ones (by hand or before the start point).
 * `monthOffset` says which month a row counts for. Null when the month or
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

  const keyOf = (ym: { year: number; month: number }) => `${ym.year}-${ym.month}`;
  const around = MONTH_OFFSETS.map((offset) => ({ offset, ...neighbourMonth(year, m, offset) }));
  const offsetOf = new Map(around.map((a) => [keyOf(a), a.offset]));

  // Money in during the last week of a month may count for the next one.
  const from = new Date(Date.UTC(year, m - 2, 1) - 7 * DAY);
  const to = new Date(Date.UTC(year, m + 1, 0));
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
    month: { select: { year: true, month: true } },
    column: { select: { name: true } },
  } satisfies Prisma.TransactionSelect;

  const [placed, open, names, sections] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        householdId,
        month: { isTemplate: false, OR: around.map((a) => ({ year: a.year, month: a.month })) },
        ignored: false,
        section: { not: null },
        ...MOVABLE,
      },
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
    loadSectionLabels(householdId),
  ]);

  const counting = await loadCountingMonth(
    prisma,
    householdId,
    open.map((t) => t.bookingDate),
  );
  // A row with a month but no column is in the inbox AND in `placed`.
  const seen = new Set<string>();
  const rows: PickerRow[] = [];
  const add = (t: (typeof open)[number], monthOffset: MonthOffset | undefined) => {
    if (monthOffset === undefined || seen.has(t.id)) return;
    if (monthOffset === 0 && isAtTarget(t, target)) return;
    seen.add(t.id);
    const complete = !t.ignored && t.monthId !== null && t.section !== null && (t.section !== "EXPENSE" || t.columnId);
    rows.push({
      id: t.id,
      merchant: t.customTitle ?? transactionTitle(t, names),
      date: t.bookingDate.toISOString().slice(0, 10),
      amount: Number(t.amount),
      group: t.ignored ? "ignored" : complete ? "assigned" : "inbox",
      place: complete ? placeLabel(t.section, t.column?.name ?? null, sections) : null,
      monthOffset,
    });
  };
  for (const t of open) add(t, offsetOf.get(keyOf(counting(t))));
  for (const t of placed) {
    if (t.month?.year && t.month.month) add(t, offsetOf.get(keyOf({ year: t.month.year, month: t.month.month })));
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
 * booking sheet's "immer hierhin" does that on purpose. One exception:
 * month-end income put in the next month teaches its sender
 * (income-sender.ts). Returns how many moved.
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
    if (res.count > 0) {
      if (target.kind === "section" && target.section === "INCOME") {
        const income = await db.transaction.findMany({
          where: { id: { in: [...ids] }, householdId, monthId, section: Section.INCOME, splitFromId: null },
          select: { bookingDate: true, counterparty: true, counterpartyIban: true, purpose: true, amount: true },
        });
        for (const t of income) await rememberIncomeMonth(db, householdId, t, { year: month.year!, month: month.month! }, { onlyLearn: true });
      }
      await linkEntries(db, householdId);
    }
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
