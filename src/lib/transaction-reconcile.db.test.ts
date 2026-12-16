// Reconciliation against a real database: PayPal purchases paid by direct
// debit count once, decisions survive the pairing, and a DKB CSV of an
// already synced account adds nothing twice. All data is synthetic.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { Prisma, TransactionSource } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { reconcilePaypal } from "@/lib/transaction-reconcile";
import {
  assignTransaction,
  countInbox,
  insertTransactions,
  loadMonthActuals,
  loadMonthTransactions,
  storeStatement,
  unassignTransaction,
} from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

const PAYPAL = readFileSync(
  fileURLToPath(new URL("./import/__fixtures__/paypal.csv", import.meta.url)),
  "utf8",
);
const GIRO = readFileSync(
  fileURLToPath(new URL("./import/__fixtures__/dkb-giro.csv", import.meta.url)),
  "utf8",
);

const DKB_HEADER = [
  '"Girokonto";"DE00 1203 0000 0000 0000 01"',
  '"Zeitraum:";"01.03.2026 - 31.03.2026"',
  '""',
  '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
].join("\n");

/** A DKB export with PayPal's direct debit for the shoe purchase in paypal.csv. */
function dkbWithPaypalDebit(date = "04.03.26", amount = "-49,90") {
  return [
    DKB_HEADER,
    `"${date}";"${date}";"Gebucht";"Erika Mustermann";"PayPal Europe S.a.r.l. et Cie S.C.A";"1040000000001 PP.0000.PP . Beispiel Shop GmbH, Ihr Einkauf bei Beispiel Shop GmbH";"Ausgang";"LU00 0000 0000 0000 0000";"${amount}";"LU00ZZZ0000000000000000000";"0000000000000";""`,
  ].join("\n");
}

let userId: string;
let householdId: string;
let monthId: string;
let foodId: string;

beforeEach(async () => {
  await resetDatabase();
  const user = await prisma.user.create({
    data: { name: "erika", email: "erika@example.invalid", passwordHash: "x" },
  });
  const household = await prisma.household.create({
    data: { name: "Zuhause", memberships: { create: { userId: user.id, role: "OWNER" } } },
  });
  const month = await prisma.month.create({ data: { householdId: household.id, year: 2026, month: 3 } });
  const food = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Shopping", position: 0 } });
  userId = user.id;
  householdId = household.id;
  monthId = month.id;
  foodId = food.id;
});

const store = (text: string) => storeStatement(prisma, { householdId, userId, text });

async function bankDebit() {
  return prisma.transaction.findFirstOrThrow({
    where: { householdId, source: TransactionSource.DKB_GIRO, counterparty: { contains: "PayPal" } },
  });
}

async function shoePayment() {
  return prisma.transaction.findFirstOrThrow({
    where: { householdId, source: TransactionSource.PAYPAL, counterparty: "Beispiel Shop GmbH" },
  });
}

describe("PayPal reconciliation", () => {
  it("pairs the bank debit with PayPal's funding row and counts the purchase once", async () => {
    await store(PAYPAL);
    const result = await store(dkbWithPaypalDebit());
    // The new bank row is paired right away, so nothing new waits in the inbox.
    expect(result).toMatchObject({ added: 1, reconciled: 1, toReview: 0 });

    const debit = await bankDebit();
    expect(debit.ignored).toBe(true);
    const funding = await prisma.transaction.findUniqueOrThrow({ where: { id: debit.matchedToId! } });
    expect(funding.kind).toBe("TRANSFER");
    expect(funding.amount.toFixed(2)).toBe("49.90");

    // Only the PayPal payment (with the real merchant) waits in the inbox.
    const payment = await shoePayment();
    await assignTransaction({
      householdId,
      transactionId: payment.id,
      choice: { kind: "column", columnId: foodId },
      learn: true,
    });
    const actuals = await loadMonthActuals(monthId);
    expect(actuals.byColumn[foodId]).toBeCloseTo(49.9);

    // The bank half is not listed; the PayPal row is.
    const listed = await loadMonthTransactions(householdId, 2026, 3);
    expect(listed.map((t) => t.id)).toContain(payment.id);
    expect(listed.map((t) => t.id)).not.toContain(debit.id);
  });

  it("works the other way round and keeps the decision made on the bank row", async () => {
    await store(dkbWithPaypalDebit());
    const debit = await bankDebit();
    // Assigned by hand without a rule, so only the hand-over can carry it.
    await assignTransaction({
      householdId,
      transactionId: debit.id,
      choice: { kind: "column", columnId: foodId },
      learn: false,
    });

    const result = await store(PAYPAL);
    expect(result.reconciled).toBe(1);

    const payment = await shoePayment();
    expect(payment).toMatchObject({ monthId, section: "EXPENSE", columnId: foodId });
    expect((await bankDebit()).ignored).toBe(true);
    expect((await loadMonthActuals(monthId)).byColumn[foodId]).toBeCloseTo(49.9);
  });

  it("applies the merchant rule learned on the bank row to the PayPal payment", async () => {
    await store(dkbWithPaypalDebit());
    await assignTransaction({
      householdId,
      transactionId: (await bankDebit()).id,
      choice: { kind: "column", columnId: foodId },
      learn: true,
    });
    await store(PAYPAL);
    const payment = await shoePayment();
    expect(payment.columnId).toBe(foodId);
    expect(payment.ruleId).not.toBeNull();
    expect((await loadMonthActuals(monthId)).byColumn[foodId]).toBeCloseTo(49.9);
  });

  it("leaves debits alone that do not match in amount or date", async () => {
    await store(PAYPAL);
    expect((await store(dkbWithPaypalDebit("04.03.26", "-49,00"))).reconciled).toBe(0);
    expect((await store(dkbWithPaypalDebit("20.03.26"))).reconciled).toBe(0);
    expect(await prisma.transaction.count({ where: { householdId, matchedToId: { not: null } } })).toBe(0);
  });

  it("is idempotent, and a paired bank row cannot be assigned or reopened", async () => {
    await store(PAYPAL);
    await store(dkbWithPaypalDebit());
    expect(await reconcilePaypal(prisma, householdId)).toBe(0);

    const debit = await bankDebit();
    const res = await assignTransaction({
      householdId,
      transactionId: debit.id,
      choice: { kind: "column", columnId: foodId },
      learn: false,
    });
    expect(res).toEqual({ ok: false, reason: "not-found" });
    expect(await unassignTransaction(householdId, debit.id)).toBe(false);
    expect((await bankDebit()).ignored).toBe(true);
    // Inbox: the shoe payment, Max's 25 € and the USD game.
    expect(await countInbox(householdId)).toBe(3);
  });

  it("never pairs across households", async () => {
    const other = await prisma.household.create({
      data: { name: "Andere", memberships: { create: { userId, role: "OWNER" } } },
    });
    await storeStatement(prisma, { householdId: other.id, userId, text: PAYPAL });
    expect((await store(dkbWithPaypalDebit())).reconciled).toBe(0);
  });
});

describe("DKB CSV of an account that is already synced", () => {
  function synced(date: string, amount: string, counterparty: string, ref: string) {
    return {
      householdId,
      createdById: userId,
      source: TransactionSource.BANK_SYNC,
      externalId: `bank:test:ref:${ref}`,
      account: "DE00120300000000000001",
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      currency: "EUR",
      counterparty,
    } satisfies Prisma.TransactionCreateManyInput;
  }

  it("adds only the bookings the sync does not have", async () => {
    await insertTransactions(prisma, householdId, [
      synced("2026-03-26", "-3.20", "CAFE BEISPIEL", "1"),
      synced("2026-03-27", "2450.00", "MUSTER ARBEITGEBER AG", "2"),
      synced("2026-03-28", "-85.00", "BEISPIEL STADTWERKE", "3"),
    ]);

    const result = await store(GIRO);
    // Rent (25.03.) is before the synced range; the second coffee is new.
    expect(result).toMatchObject({ total: 5, added: 2, duplicates: 3 });
    const csvRows = await prisma.transaction.findMany({
      where: { householdId, source: TransactionSource.DKB_GIRO },
      select: { counterparty: true },
    });
    expect(csvRows.map((r) => r.counterparty).sort()).toEqual(["Café Beispiel", "Muster Vermietung"]);
  });

  it("does not drop rows of another account", async () => {
    await insertTransactions(prisma, householdId, [
      { ...synced("2026-03-28", "-85.00", "BEISPIEL STADTWERKE", "1"), account: "DE99000000000000000000" },
    ]);
    expect((await store(GIRO)).added).toBe(5);
  });
});
