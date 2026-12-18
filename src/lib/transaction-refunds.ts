// Puts refunds into the category and month of the purchase they refund.
// Server only (Prisma). Pure matching: refunds.ts.
//
// Runs in categorizeInbox before the rules: an order number shared with a
// purchase is surer than a merchant rule (a rule learned from one refund
// as "Einnahme" would otherwise turn every later refund into income).
// Inbox rows move, and income that a rule or the plan placed (the refund
// can arrive before anyone sorted the purchase); never a decision someone
// made by hand.

import { AutoReason, Prisma, Section, type PrismaClient } from "@prisma/client";

import { MAX_REFUND_DAYS, refundedPurchase } from "@/lib/refunds";
import { INBOX_WHERE } from "@/lib/transaction-inbox";

type Db = PrismaClient | Prisma.TransactionClient;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Rows a refund may be taken from: the inbox, or income a rule or the plan placed. */
const MOVABLE = {
  OR: [
    INBOX_WHERE,
    {
      ignored: false,
      section: Section.INCOME,
      matchedToId: null,
      splitFromId: null,
      OR: [{ ruleId: { not: null } }, { autoReason: AutoReason.PLAN }],
    },
  ],
} satisfies Prisma.TransactionWhereInput;

/** Returns how many refunds were placed. */
export async function assignRefunds(db: Db, householdId: string): Promise<number> {
  const refunds = await db.transaction.findMany({
    where: { householdId, ...MOVABLE, currency: "EUR", amount: { gt: 0 }, purpose: { not: null } },
    select: { id: true, purpose: true, bookingDate: true, amount: true },
  });
  if (refunds.length === 0) return 0;

  const earliest = Math.min(...refunds.map((r) => r.bookingDate.getTime())) - MAX_REFUND_DAYS * DAY_MS;
  const purchases = await db.transaction.findMany({
    where: {
      householdId,
      ignored: false,
      currency: "EUR",
      section: Section.EXPENSE,
      monthId: { not: null },
      columnId: { not: null },
      amount: { lt: 0 },
      bookingDate: { gte: new Date(earliest) },
    },
    select: { id: true, purpose: true, bookingDate: true, amount: true, monthId: true, columnId: true },
  });
  if (purchases.length === 0) return 0;
  const facts = purchases.map((p) => ({ ...p, amount: Number(p.amount) }));

  let placed = 0;
  for (const r of refunds) {
    const purchase = refundedPurchase({ ...r, amount: Number(r.amount) }, facts);
    if (!purchase) continue;
    const res = await db.transaction.updateMany({
      // Re-check: nobody decided it by hand in the meantime.
      where: { id: r.id, householdId, ...MOVABLE },
      data: {
        ignored: false,
        monthId: purchase.monthId,
        section: Section.EXPENSE,
        columnId: purchase.columnId,
        ruleId: null,
        entryId: null,
        autoReason: AutoReason.REFUND,
      },
    });
    placed += res.count;
  }
  return placed;
}
