// The inbox condition, shared by transactions.ts and transaction-autocat.ts
// (its own module so the two do not import each other).

import { Section, type Prisma } from "@prisma/client";

/**
 * The inbox ("zu prüfen"): not ignored, and no complete assignment. A
 * deleted month or column nulls the reference, which lands the transaction
 * here again.
 */
export const INBOX_WHERE = {
  ignored: false,
  OR: [{ monthId: null }, { section: null }, { section: Section.EXPENSE, columnId: null }],
} satisfies Prisma.TransactionWhereInput;
