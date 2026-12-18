// Splitting a transaction across categories. Server only (Prisma).
//
// The parts are transactions of their own (source SPLIT, splitFromId = the
// original) with their share and assignment, so actuals, the paid/open
// links and the carry-over chain need no special case. The original stays
// as the record of what the bank booked: it is marked ignored, keeps its
// dedup key (a re-import adds nothing) and is shown in lists with its
// parts. Callers check authorization first and pass a verified householdId.

import { Prisma, Section, TransactionSource } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { linkEntries } from "@/lib/entry-links";
import { signedPart, validateSplit, type SplitError, type SplitPart } from "@/lib/split";

export type SplitResult = { ok: true } | { ok: false; reason: SplitError | "not-found" | "no-month" | "no-column" };

/**
 * A transaction that can be split: a payment of the household that is not
 * the bank half of a PayPal pair and not itself a part.
 */
const SPLITTABLE = {
  matchedToId: null,
  splitFromId: null,
  kind: "PAYMENT",
} satisfies Prisma.TransactionWhereInput;

/**
 * Splits (or re-splits) a transaction into parts in one budget month. The
 * parts replace any earlier ones. Shares are unsigned cents and must add up
 * to the whole amount.
 */
export async function splitTransaction(args: {
  householdId: string;
  transactionId: string;
  month: { year: number; month: number };
  parts: SplitPart[];
}): Promise<SplitResult> {
  const { householdId } = args;
  return prisma.$transaction(async (db) => {
    const t = await db.transaction.findFirst({
      where: { id: args.transactionId, householdId, ...SPLITTABLE },
    });
    if (!t) return { ok: false, reason: "not-found" } as const;
    const totalCents = Math.round(Number(t.amount) * 100);
    const invalid = validateSplit(totalCents, args.parts);
    if (invalid) return { ok: false, reason: invalid } as const;

    const month = await db.month.findFirst({
      where: { householdId, isTemplate: false, year: args.month.year, month: args.month.month },
      select: { id: true, columns: { select: { id: true } } },
    });
    if (!month) return { ok: false, reason: "no-month" } as const;
    const columnIds = new Set(month.columns.map((c) => c.id));
    if (args.parts.some((p) => p.target.kind === "column" && !columnIds.has(p.target.columnId))) {
      return { ok: false, reason: "no-column" } as const;
    }

    await db.transaction.deleteMany({ where: { householdId, splitFromId: t.id } });
    await db.transaction.createMany({
      data: args.parts.map((p, i) => ({
        householdId,
        createdById: t.createdById,
        source: TransactionSource.SPLIT,
        kind: t.kind,
        // Unique per household, stable per position: re-splitting replaces.
        externalId: `split:${t.id}:${i}`,
        account: t.account,
        bookingDate: t.bookingDate,
        valueDate: t.valueDate,
        amount: new Prisma.Decimal(signedPart(totalCents, p.cents)).div(100),
        currency: t.currency,
        counterparty: t.counterparty,
        counterpartyIban: t.counterpartyIban,
        purpose: t.purpose,
        bookingText: t.bookingText,
        splitFromId: t.id,
        monthId: month.id,
        section: p.target.kind === "column" ? Section.EXPENSE : p.target.section,
        columnId: p.target.kind === "column" ? p.target.columnId : null,
      })),
    });
    // The original no longer counts; its parts do.
    await db.transaction.update({
      where: { id: t.id },
      data: { ignored: true, monthId: null, section: null, columnId: null, ruleId: null, autoReason: null, entryId: null },
    });
    await linkEntries(db, householdId);
    return { ok: true } as const;
  });
}

/**
 * Undoes a split: the parts are deleted and the original goes back to the
 * inbox, where the rules and suggestions pick it up again.
 */
export async function unsplitTransaction(householdId: string, transactionId: string): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const removed = await db.transaction.deleteMany({ where: { householdId, splitFromId: transactionId } });
    if (removed.count === 0) return false;
    await db.transaction.update({
      where: { id: transactionId, householdId },
      data: { ignored: false },
    });
    await linkEntries(db, householdId);
    return true;
  });
}
