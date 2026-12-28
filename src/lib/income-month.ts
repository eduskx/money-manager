// Puts automatic placements back into the calendar month of their booking.
// Server only (Prisma).
//
// A booking counts for the month it is dated in, except month-end salary,
// which counts for the next month that plans it (countingMonth in
// salary-month.ts, Edu 2026-12-19). Older versions also moved early rent and
// savings transfers. This pass sends rows that sit in another month than
// the one they count for back to the inbox, where rules and the automatic
// step place them again. It also catches a plan change (a salary entry
// added to next month later). A decision someone made by hand (no rule, no autoReason)
// is never touched; refunds, split parts and own-account transfers keep
// their own placement logic.

import { AutoReason, Prisma, TransactionSource, type PrismaClient } from "@prisma/client";

import { planStart } from "@/lib/auto-categorize";
import { isBeforeStart, laterDate, monthStartDate } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { loadCountingMonth } from "@/lib/entry-links";

type Db = PrismaClient | Prisma.TransactionClient;

const INBOX_DATA = {
  monthId: null,
  section: null,
  columnId: null,
  ruleId: null,
  entryId: null,
  autoReason: null,
} satisfies Prisma.TransactionUncheckedUpdateManyInput;

/**
 * Sends rule-placed and automatically placed bookings that sit in another
 * month than the one they count for back to the inbox, and frees bookings
 * marked "before the plan" that now count for a plan month. Returns how
 * many rows moved.
 */
export async function moveStrayBookings(db: Db, householdId: string): Promise<number> {
  const months = await db.month.findMany({
    where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
    select: { id: true, year: true, month: true },
  });
  if (months.length === 0) return 0;
  const monthOf = new Map(months.map((m) => [m.id, { year: m.year!, month: m.month! }]));
  const budgetStart = await loadBudgetStart(db, householdId);
  const start = laterDate(
    planStart(months.map((m) => ({ year: m.year!, month: m.month! }))),
    budgetStart ? monthStartDate(budgetStart) : null,
  );

  const placed = await db.transaction.findMany({
    where: {
      householdId,
      ignored: false,
      monthId: { not: null },
      splitFromId: null,
      source: { not: TransactionSource.SPLIT },
      OR: [{ ruleId: { not: null } }, { autoReason: { notIn: [AutoReason.REFUND, AutoReason.TRANSFER] } }],
    },
    select: { id: true, monthId: true, bookingDate: true, counterparty: true, purpose: true, amount: true, counterpartyIban: true },
  });
  const beforePlan = start
    ? await db.transaction.findMany({
        where: { householdId, ignored: true, autoReason: AutoReason.BEFORE_PLAN },
        select: { id: true, bookingDate: true, counterparty: true, purpose: true, amount: true, counterpartyIban: true },
      })
    : [];
  const dates = [...placed, ...beforePlan].map((t) => t.bookingDate);
  const countsFor = await loadCountingMonth(db, householdId, dates);
  // A remembered sender (income-sender.ts) only decides where NEW bookings go:
  // older ones in their calendar month, and the ones before the plan, stay.
  const plannedFor = await loadCountingMonth(db, householdId, dates, { planOnly: true });
  const stray = placed.filter((t) => {
    const ym = monthOf.get(t.monthId!);
    return (
      ym !== undefined &&
      [countsFor(t), plannedFor(t)].every((counts) => ym.year !== counts.year || ym.month !== counts.month)
    );
  });
  let moved = 0;
  if (stray.length > 0) {
    const res = await db.transaction.updateMany({
      // Re-check: still automatic, so a decision made meanwhile survives.
      where: {
        id: { in: stray.map((t) => t.id) },
        householdId,
        ignored: false,
        OR: [{ ruleId: { not: null } }, { autoReason: { not: null } }],
      },
      data: INBOX_DATA,
    });
    moved += res.count;
  }

  if (start) {
    const free = beforePlan.filter((t) => {
      const booked = plannedFor(t);
      return !isBeforeStart(booked, budgetStart) && Date.UTC(booked.year, booked.month - 1, 1) >= start.getTime();
    });
    if (free.length > 0) {
      const res = await db.transaction.updateMany({
        where: { id: { in: free.map((t) => t.id) }, householdId, ignored: true, autoReason: AutoReason.BEFORE_PLAN },
        data: { ignored: false, autoReason: null },
      });
      moved += res.count;
    }
  }
  return moved;
}
