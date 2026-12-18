// Puts automatic placements back into the calendar month of their booking.
// Server only (Prisma).
//
// A booking counts for the month it is dated in (strict calendar month,
// Edu 2026-12-18). Older versions moved month-end income, early rent and
// savings transfers into the next month. This pass sends such rows back to
// the inbox, where rules and the automatic step place them again in their
// booking month. A decision someone made by hand (no rule, no autoReason)
// is never touched; refunds, split parts and own-account transfers keep
// their own placement logic.

import { AutoReason, Prisma, TransactionSource, type PrismaClient } from "@prisma/client";

import { planStart } from "@/lib/auto-categorize";
import { isBeforeStart, laterDate, monthStartDate } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { bookingMonth } from "@/lib/entry-links";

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
 * month than their booking month back to the inbox, and frees bookings
 * marked "before the plan" that now fall into a plan month. Returns how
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
    select: { id: true, monthId: true, bookingDate: true },
  });
  const stray = placed.filter((t) => {
    const ym = monthOf.get(t.monthId!);
    const booked = bookingMonth(t.bookingDate);
    return ym !== undefined && (ym.year !== booked.year || ym.month !== booked.month);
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
    const beforePlan = await db.transaction.findMany({
      where: { householdId, ignored: true, autoReason: AutoReason.BEFORE_PLAN },
      select: { id: true, bookingDate: true },
    });
    const free = beforePlan.filter((t) => {
      const booked = bookingMonth(t.bookingDate);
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
