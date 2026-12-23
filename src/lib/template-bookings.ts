// "Neu > Aus Umsätzen" in the Monatsgrundlage (Edu, 2026-12-23). It belongs
// to no month, so a booking can't be assigned there: the plan entry copies
// the booking's name and amount, the booking itself stays where it is.
// Callers pass a householdId they have verified.

import { AutoReason, Section, TransactionKind, type Prisma } from "@prisma/client";

import {
  MONTH_OFFSETS,
  neighbourMonth,
  type BookingTarget,
  type MonthOffset,
  type PickerRow,
} from "@/lib/booking-picker";
import { berlinToday } from "@/lib/entry-pill";
import { lockHousehold } from "@/lib/household";
import { loadMerchantNames } from "@/lib/merchant-names";
import { isSteady } from "@/lib/plan-from-booking";
import { entryNameFor } from "@/lib/plan-suggestions";
import { prisma } from "@/lib/prisma";
import { NOT_OWN_ACCOUNT } from "@/lib/transaction-inbox";
import { merchantKey, transactionTitle } from "@/lib/transaction-rules";

type Tx = Prisma.TransactionClient;

const sectionOf = (target: BookingTarget): Section => (target.kind === "column" ? Section.EXPENSE : target.section);

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("de-DE") === b.trim().toLocaleLowerCase("de-DE");

/** Bookings an entry of this section can be copied from: right direction, no doubles. */
function copyable(householdId: string, target: BookingTarget) {
  return {
    householdId,
    kind: TransactionKind.PAYMENT,
    currency: "EUR",
    amount: sectionOf(target) === Section.INCOME ? { gt: 0 } : { lt: 0 },
    matchedToId: null,
    splitParts: { none: {} },
    // History from before the first plan month is as good a source as any.
    AND: [NOT_OWN_ACCOUNT, { OR: [{ ignored: false }, { autoReason: AutoReason.BEFORE_PLAN }] }],
  } satisfies Prisma.TransactionWhereInput;
}

/**
 * The Monatsgrundlage with the entries of the target; null when there is
 * none, the category is not in it, or it has a Richtwert (its entries would
 * not count).
 */
async function findTarget(db: Tx, householdId: string, target: BookingTarget) {
  const template = await db.month.findFirst({
    where: { householdId, isTemplate: true },
    select: {
      id: true,
      columns: { select: { id: true, budgetLimit: true } },
      entries: { select: { label: true, matchKey: true, position: true, section: true, columnId: true } },
    },
  });
  if (!template) return null;
  if (target.kind === "column") {
    const column = template.columns.find((c) => c.id === target.columnId);
    if (!column || column.budgetLimit !== null) return null;
  }
  const columnId = target.kind === "column" ? target.columnId : null;
  const here = template.entries.filter((e) => e.section === sectionOf(target) && e.columnId === columnId);
  return { id: template.id, columnId, here };
}

/**
 * The bookings of the running month and the two before, without the ones
 * the target already has an entry for. `monthOffset` is seen from LAST
 * month, so the running one is 1. Null when the target can't take entries.
 */
export async function loadTemplatePickerRows(
  householdId: string,
  target: BookingTarget,
  now = new Date(),
): Promise<PickerRow[] | null> {
  const found = await findTarget(prisma, householdId, target);
  if (!found) return null;
  const [year, month] = berlinToday(now).split("-").map(Number);
  const last = neighbourMonth(year, month, -1);
  const offsets = new Map<string, MonthOffset>(
    MONTH_OFFSETS.map((offset) => {
      const m = neighbourMonth(last.year, last.month, offset);
      return [`${m.year}-${String(m.month).padStart(2, "0")}`, offset];
    }),
  );
  const [rows, names] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        ...copyable(householdId, target),
        bookingDate: { gte: new Date(Date.UTC(last.year, last.month - 2, 1)), lt: new Date(Date.UTC(year, month, 1)) },
      },
      select: {
        id: true,
        counterparty: true,
        purpose: true,
        bookingText: true,
        bookingDate: true,
        amount: true,
        customTitle: true,
        entry: { select: { label: true } },
      },
    }),
    loadMerchantNames(householdId),
  ]);
  return rows.flatMap((t) => {
    const date = t.bookingDate.toISOString().slice(0, 10);
    const monthOffset = offsets.get(date.slice(0, 7));
    const merchant = t.customTitle ?? transactionTitle(t, names);
    const key = merchantKey(t.counterparty, t.purpose);
    const known = found.here.some(
      (e) =>
        sameName(e.label, merchant) ||
        (key !== null && e.matchKey === key) ||
        // "Beispiel Stadtwerke" pays the entry "Strom" in its month.
        (t.entry !== null && sameName(e.label, t.entry.label)),
    );
    if (monthOffset === undefined || known) return [];
    return { id: t.id, merchant, date, amount: Number(t.amount), group: "assigned" as const, place: null, monthOffset };
  });
}

/**
 * Adds one entry per booking to the target of the Monatsgrundlage and
 * returns how many. The same charge picked from two months gives one entry.
 * An entry recognises its merchant from then on, unless the merchant mostly
 * costs something else (Amazon) or it is money put aside.
 */
export async function copyBookingsToTemplate(
  householdId: string,
  ids: readonly string[],
  target: BookingTarget,
): Promise<number> {
  return prisma.$transaction(async (db) => {
    await lockHousehold(db, householdId);
    const found = await findTarget(db, householdId, target);
    if (!found) return 0;
    const section = sectionOf(target);
    const names = await loadMerchantNames(householdId, db);
    const bookings = await db.transaction.findMany({
      where: { ...copyable(householdId, target), id: { in: [...ids] } },
      orderBy: [{ bookingDate: "desc" }, { id: "asc" }],
      select: {
        id: true,
        counterparty: true,
        purpose: true,
        bookingText: true,
        bookingDate: true,
        amount: true,
        customTitle: true,
      },
    });
    let position = Math.max(-1, ...found.here.map((e) => e.position)) + 1;
    const data: Prisma.EntryCreateManyInput[] = [];
    const seen = new Set<string>();
    for (const t of bookings) {
      const key = section === Section.RUECKLAGE ? null : merchantKey(t.counterparty, t.purpose);
      const steady = section !== Section.EXPENSE || key === null || (await isSteady(db, householdId, t, key));
      const label = t.customTitle ?? entryNameFor(transactionTitle(t, names), "fixed", steady);
      const amount = t.amount.abs();
      const same = `${label.toLocaleLowerCase("de-DE")}|${amount.toFixed(2)}`;
      if (seen.has(same)) continue;
      seen.add(same);
      data.push({
        monthId: found.id,
        section,
        columnId: found.columnId,
        label,
        amount,
        matchKey: steady ? key : null,
        position: position++,
      });
    }
    if (data.length > 0) await db.entry.createMany({ data });
    return data.length;
  });
}
