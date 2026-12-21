// What happens to the bank bookings of a plan entry that is deleted.
// Server only (Prisma).
//
// An entry is the plan, its linked bookings are what really happened.
// Deleting the plan must never move a booking: a month-end salary counts
// for the next month only while an income entry there fits it
// (countingMonth), so without this the next sync would send it back to
// the month it is dated in (Edu, 2026-12-21: "both entries are gone").
// The booking's current place becomes a decision made by hand, which no
// automatic pass moves again.

import { AutoReason, Prisma, type PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/** Automatic reasons whose rows moveStrayBookings would move again. */
const MOVABLE = [AutoReason.PLAN, AutoReason.MERCHANT_LIST, AutoReason.BEFORE_PLAN];

/**
 * Keeps the bookings linked to these entries where they are. Call it
 * before the entries are deleted, in the same transaction.
 */
export async function keepLinkedBookings(db: Db, householdId: string, entryIds: string[]): Promise<number> {
  if (entryIds.length === 0) return 0;
  const res = await db.transaction.updateMany({
    where: {
      householdId,
      entryId: { in: entryIds },
      monthId: { not: null },
      OR: [{ ruleId: { not: null } }, { autoReason: { in: MOVABLE } }],
    },
    data: { ruleId: null, autoReason: null },
  });
  return res.count;
}
