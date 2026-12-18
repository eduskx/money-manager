// The November case (Edu, 2026-12-18): own transfers around the month end,
// two bookings from the same sender, Amazon and its refunds. Every amount,
// name and number here is synthetic, shaped like a real DKB month.

import { AutoReason, Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { assignTransaction, categorizeInbox } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

const GIRO = "DE00100000000000001111";
const SAVINGS = "DE00100000000000002222";
let householdId: string;
let nov: { id: string };
let seq = 0;

async function tx(date: string, amount: number, counterparty: string, purpose: string, counterpartyIban?: string) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      account: GIRO,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      counterpartyIban,
      purpose,
    },
  });
}

const reload = (id: string) =>
  prisma.transaction.findUniqueOrThrow({ where: { id }, include: { entry: { select: { label: true } } } });

beforeEach(async () => {
  await resetDatabase();
  const user = await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } });
  householdId = (
    await prisma.household.create({
      data: { name: "Wir", startYear: 2026, startMonth: 11, openingBalance: new Prisma.Decimal(0) },
    })
  ).id;
  await prisma.membership.create({ data: { userId: user.id, householdId, role: "OWNER" } });
  const savings = await prisma.savingsAccount.create({ data: { householdId, name: "Tagesgeld", position: 0 } });
  const connection = await prisma.bankConnection.create({
    data: { householdId, userId: user.id, aspspName: "DKB", aspspCountry: "DE", sessionIdSealed: "x", validUntil: new Date("2027-06-01") },
  });
  await prisma.bankAccount.createMany({
    data: [
      { connectionId: connection.id, identificationHash: "h-giro", uidSealed: "x", iban: GIRO, name: "Giro" },
      {
        connectionId: connection.id,
        identificationHash: "h-tg",
        uidSealed: "y",
        iban: SAVINGS,
        name: "Tagesgeld",
        role: "SAVINGS",
        savingsAccountId: savings.id,
      },
    ],
  });
  await prisma.month.create({ data: { householdId, year: 2026, month: 10 } });
  nov = await prisma.month.create({ data: { householdId, year: 2026, month: 11 } });
  for (const [position, name] of ["Fixkosten", "Einkäufe / Essen / Leben", "Weihnachten"].entries()) {
    await prisma.expenseColumn.create({ data: { monthId: nov.id, name, position } });
  }
  const income = (label: string, amount: number, matchKey: string | null = null) =>
    prisma.entry.create({ data: { monthId: nov.id, section: Section.INCOME, label, amount, matchKey } });
  await income("Gehalt", 2145.64, "muster werke");
  await income("Edenred Ersatz", 50);
  await income("Puffer", 100, "erika muster");
  await income("Für Weihnachten", 700);
  await prisma.entry.create({
    data: { monthId: nov.id, section: Section.RUECKLAGE, label: "Weihnachten", amount: 850, matchKey: "erika muster" },
  });
  // Learned once from a refund assigned as income.
  await prisma.categoryRule.create({
    data: { householdId, key: "amazon eu", label: "AMAZON EU", ignore: false, section: Section.INCOME },
  });
});

describe("month edges and same-sender bookings", () => {
  it("puts every booking where Edu's plan expects it", async () => {
    const buffer = await tx("2026-10-29", 50, "Erika Muster", "Puffer 2 Oktober", SAVINGS);
    await tx("2026-11-01", 2145.64, "Muster Werke GmbH", "Lohn - Gehalt Abrechnung 10/2026");
    const early = await tx("2026-10-30", -700, "Erika Muster", "Weihnachten", SAVINGS);
    const rest = await tx("2026-11-02", -150, "Erika Muster", "Weihnachten", SAVINGS);
    const expenses = await tx("2026-11-03", 50, "Muster Werke GmbH", "Private Auslage / Rewe");
    const november = await tx("2026-11-17", 100, "Erika Muster", "Puffer November", SAVINGS);
    const back = await tx("2026-11-20", 700, "Erika Muster", "", SAVINGS);
    // Sorted by hand as income, like Edu did.
    await prisma.transaction.update({ where: { id: expenses.id }, data: { monthId: nov.id, section: Section.INCOME } });

    await categorizeInbox(prisma, householdId);

    // October's buffer stays October's: before the start, out of the plan.
    expect(await reload(buffer.id)).toMatchObject({ ignored: true, autoReason: AutoReason.BEFORE_PLAN });
    // Strict calendar month: 30.10. is October's (before the start), 2.11. November's.
    expect(await reload(early.id)).toMatchObject({ ignored: true, autoReason: AutoReason.BEFORE_PLAN });
    expect(await reload(rest.id)).toMatchObject({ monthId: nov.id, section: Section.RUECKLAGE, entry: { label: "Weihnachten" } });
    // Same sender, other entries: the salary pays Gehalt, the employer's refund and the money back.
    expect((await reload(expenses.id)).entry?.label).toBe("Edenred Ersatz");
    expect((await reload(november.id)).entry?.label).toBe("Puffer");
    expect((await reload(back.id)).entry?.label).toBe("Für Weihnachten");
  });

  it("leaves Amazon to the person and puts its refund into the purchase's category", async () => {
    const order = "028-0000000-1111111";
    const purchase = await tx("2026-11-23", -203.99, "AMAZON EU S.A R.L., NIEDERLASSUNG", `${order} Amazon.de ABCDEFGH1`);
    const refund = await tx("2026-11-25", 25.71, "AMAZON EU S.A R.L., NIEDERLASSUNG", `${order} Amazon.de ZYXWVUT2`);
    // A merchant-list guess from before the change goes back to be decided again.
    const einkauf = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: nov.id, position: 1 } });
    const prime = await tx("2026-11-10", -7.99, "AMAZON EU S.A R.L., NIEDERLASSUNG", "D01-0000000-2222222 AMZNPrime DE");
    await prisma.transaction.update({
      where: { id: prime.id },
      data: { monthId: nov.id, section: Section.EXPENSE, columnId: einkauf.id, autoReason: AutoReason.MERCHANT_LIST },
    });

    await categorizeInbox(prisma, householdId);
    // The income rule never turns a purchase into negative income.
    expect(await reload(purchase.id)).toMatchObject({ monthId: null, section: null });
    expect(await reload(prime.id)).toMatchObject({ monthId: null, section: null, autoReason: null });
    // Until the purchase is sorted, the rule's guess stands.
    expect(await reload(refund.id)).toMatchObject({ section: Section.INCOME });

    const xmas = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: nov.id, name: "Weihnachten" } });
    await assignTransaction({
      householdId,
      transactionId: purchase.id,
      choice: { kind: "column", columnId: xmas.id },
      learn: false,
    });
    await categorizeInbox(prisma, householdId);
    expect(await reload(refund.id)).toMatchObject({
      monthId: nov.id,
      section: Section.EXPENSE,
      columnId: xmas.id,
      autoReason: AutoReason.REFUND,
    });
  });
});
