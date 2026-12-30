// "Rückgängig" after deleting a budget entry or a savings movement.
// Server only (Prisma).
//
// Deleting returns a snapshot, the page keeps it while the toast is shown and
// sends it back to restore. The snapshot comes from the browser, so nothing in
// it is trusted: every id it names must belong to the household, and what is
// gone in the meantime is left out (a rule, a Rate) or stops the restore (the
// month, the category). Rows keep their id, so sending it twice restores once.

import { AutoReason, Prisma, Section } from "@prisma/client";
import { z } from "zod";

import { linkEntries } from "@/lib/entry-links";
import { prisma } from "@/lib/prisma";

type Db = Prisma.TransactionClient;

const id = z.string().min(1).max(64);
const amount = z.string().regex(/^-?\d{1,10}(\.\d{1,2})?$/);
const label = z.string().max(500);
const formula = z.string().max(500).nullable();
const position = z.number().int().min(-1_000_000).max(1_000_000);
const calendarMonth = z.number().int().min(1).max(12).nullable();
const year = z.number().int().min(1900).max(2200).nullable();

export const DeletedEntrySchema = z.object({
  kind: z.literal("entry"),
  entry: z.object({
    id,
    section: z.nativeEnum(Section),
    label,
    amount,
    formula,
    position,
    createdAt: z.date(),
    monthId: id,
    columnId: id.nullable(),
    dueDay: z.number().int().min(1).max(31).nullable(),
    repeatMonths: z.number().int().min(1).max(12).nullable(),
    dueMonth: calendarMonth,
    installmentCount: z.number().int().min(1).max(1000).nullable(),
    installmentFromYear: year,
    installmentFromMonth: calendarMonth,
    installmentId: id.nullable(),
    markedPaid: z.boolean(),
    matchKey: z.string().max(200).nullable(),
    savingsAccountId: id.nullable(),
  }),
  /** The bookings that paid it, with what placed them there. */
  bookings: z
    .array(
      z.object({
        id,
        ruleId: id.nullable(),
        autoReason: z.nativeEnum(AutoReason).nullable(),
        entryManual: z.boolean(),
      }),
    )
    .max(1000),
  /** The savings deposit made from it. */
  depositId: id.nullable(),
});

export const DeletedMovementSchema = z.object({
  kind: z.literal("movement"),
  movement: z.object({
    id,
    label,
    amount,
    formula,
    year,
    date: z.date().nullable(),
    position,
    createdAt: z.date(),
    sourceEntryId: id.nullable(),
    fromBank: z.boolean(),
    blockId: id,
  }),
});

export const DeletedSchema = z.discriminatedUnion("kind", [DeletedEntrySchema, DeletedMovementSchema]);

export type DeletedEntry = z.infer<typeof DeletedEntrySchema>;
export type DeletedMovement = z.infer<typeof DeletedMovementSchema>;
export type Deleted = z.infer<typeof DeletedSchema>;

/** Reads what restoreDeleted needs. Call it before anything is changed. */
export async function snapshotEntry(db: Db, entryId: string): Promise<DeletedEntry> {
  const { transactions, savingsDeposit, amount: value, ...entry } = await db.entry.findUniqueOrThrow({
    where: { id: entryId },
    include: {
      transactions: { select: { id: true, ruleId: true, autoReason: true, entryManual: true } },
      savingsDeposit: { select: { id: true } },
    },
  });
  return {
    kind: "entry",
    entry: { ...entry, amount: value.toFixed(2) },
    bookings: transactions,
    depositId: savingsDeposit?.id ?? null,
  };
}

/** Puts the deleted row back. False when its place no longer exists. */
export async function restoreDeleted(householdId: string, deleted: Deleted): Promise<boolean> {
  return prisma.$transaction((db) =>
    deleted.kind === "entry" ? restoreEntry(db, householdId, deleted) : restoreMovement(db, householdId, deleted),
  );
}

async function restoreEntry(db: Db, householdId: string, { entry, bookings, depositId }: DeletedEntry): Promise<boolean> {
  if ((entry.section === Section.EXPENSE) !== (entry.columnId !== null)) return false;
  const month = await db.month.count({ where: { id: entry.monthId, householdId } });
  if (month === 0) return false;
  if (entry.columnId) {
    const column = await db.expenseColumn.count({ where: { id: entry.columnId, monthId: entry.monthId } });
    if (column === 0) return false;
  }

  const plan = entry.installmentId
    ? await db.installmentPlan.count({ where: { id: entry.installmentId, householdId } })
    : 0;
  const account = entry.savingsAccountId
    ? await db.savingsAccount.count({ where: { id: entry.savingsAccountId, householdId } })
    : 0;
  const { count } = await db.entry.createMany({
    data: {
      ...entry,
      savingsAccountId: account ? entry.savingsAccountId : null,
      // installmentCount and installmentId are only ever set together.
      ...(plan
        ? {}
        : { installmentId: null, installmentCount: null, installmentFromYear: null, installmentFromMonth: null }),
    },
    skipDuplicates: true,
  });
  if (count === 0) return true; // Already back, e.g. the same request sent twice.

  const ruleIds = [...new Set(bookings.flatMap((b) => (b.ruleId ? [b.ruleId] : [])))];
  const rules = new Set(
    (await db.categoryRule.findMany({ where: { id: { in: ruleIds }, householdId }, select: { id: true } })).map((r) => r.id),
  );
  for (const b of bookings) {
    await db.transaction.updateMany({
      // Only while it still sits where the entry was and pays nothing else.
      where: {
        id: b.id,
        householdId,
        monthId: entry.monthId,
        section: entry.section,
        columnId: entry.columnId,
        entryId: null,
        ignored: false,
      },
      data: {
        entryId: entry.id,
        entryManual: b.entryManual,
        ruleId: b.ruleId && rules.has(b.ruleId) ? b.ruleId : null,
        autoReason: b.autoReason,
      },
    });
  }
  if (depositId) {
    await db.tagesgeldEntry.updateMany({
      where: { id: depositId, sourceEntryId: null, block: { account: { householdId } } },
      data: { sourceEntryId: entry.id },
    });
  }
  await linkEntries(db, householdId);
  return true;
}

async function restoreMovement(db: Db, householdId: string, { movement }: DeletedMovement): Promise<boolean> {
  const block = await db.tagesgeldBlock.count({ where: { id: movement.blockId, account: { householdId } } });
  if (block === 0) return false;
  const source = movement.sourceEntryId
    ? await db.entry.count({ where: { id: movement.sourceEntryId, month: { householdId } } })
    : 0;
  // A reserve booked again in the meantime holds the unique sourceEntryId: the
  // money is already on the account, so skipping the row is right.
  await db.tagesgeldEntry.createMany({
    data: { ...movement, sourceEntryId: source ? movement.sourceEntryId : null, fromBank: source ? movement.fromBank : false },
    skipDuplicates: true,
  });
  return true;
}
