// Replaces IBANs stored before 2026-12-30 with fingerprints. Server only.
//
// A SQL migration can't do it (the key lives in the environment), so each
// household is converted before its next bank sync or CSV import. All of its
// rows at once, because bookings and accounts are compared with each other.
// Can be removed once no household has a readable IBAN left.

import type { Prisma, PrismaClient } from "@prisma/client";

import { accountFingerprint, FINGERPRINT_PREFIX, lastFour } from "@/lib/iban-fingerprint";

type Db = PrismaClient | Prisma.TransactionClient;

export async function replaceStoredIbans(db: Db, householdId: string): Promise<void> {
  const like = `${FINGERPRINT_PREFIX}%`;
  const found = await db.$queryRaw<{ value: string }[]>`
    SELECT "account" AS value FROM "Transaction"
      WHERE "householdId" = ${householdId} AND "account" NOT LIKE ${like}
    UNION
    SELECT "counterpartyIban" FROM "Transaction"
      WHERE "householdId" = ${householdId} AND "counterpartyIban" NOT LIKE ${like}
    UNION
    SELECT a."iban" FROM "BankAccount" a JOIN "BankConnection" c ON c."id" = a."connectionId"
      WHERE c."householdId" = ${householdId} AND a."iban" NOT LIKE ${like}`;
  if (found.length === 0) return;

  const plain = found.map((f) => f.value);
  const prints = plain.map((value) => accountFingerprint(householdId, value));
  const endings = plain.map(lastFour);

  // One statement, so the three columns never disagree.
  await db.$executeRaw`
    WITH map AS (
      SELECT * FROM unnest(${plain}::text[], ${prints}::text[], ${endings}::text[]) AS m(plain, print, ending)
    ), accounts AS (
      UPDATE "BankAccount" a SET "iban" = m.print, "ibanLast4" = m.ending
      FROM map m, "BankConnection" c
      WHERE c."id" = a."connectionId" AND c."householdId" = ${householdId} AND a."iban" = m.plain
    )
    UPDATE "Transaction" t SET
      "account" = COALESCE((SELECT print FROM map WHERE plain = t."account"), t."account"),
      "counterpartyIban" = COALESCE((SELECT print FROM map WHERE plain = t."counterpartyIban"), t."counterpartyIban")
    WHERE t."householdId" = ${householdId}
      AND (t."account" NOT LIKE ${like} OR t."counterpartyIban" NOT LIKE ${like})`;
}
