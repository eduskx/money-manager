// Automatic categorization against a real database: plan entries, the
// merchant list, old bookings before the plan, and what stays untouched.
// All data is synthetic.

import { AutoReason, Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { assignTransaction, categorizeInbox, countInbox, unassignTransaction } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let householdId: string;
let otherHouseholdId: string;
let seq = 0;

async function tx(
  date: string,
  amount: number,
  counterparty: string,
  extra: Partial<Prisma.TransactionUncheckedCreateInput> = {},
) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      ...extra,
    },
  });
}

/** March 2026: Fixkosten (Miete 850), Essen, Abos (Netflix 13,99); income Gehalt. */
async function seedMarch(id = householdId) {
  const month = await prisma.month.create({ data: { householdId: id, year: 2026, month: 3 } });
  const fix = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Fixkosten", position: 0 } });
  const food = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Essen", position: 1 } });
  const abos = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Abos", position: 2 } });
  await prisma.entry.createMany({
    data: [
      { monthId: month.id, section: Section.INCOME, label: "Gehalt", amount: 2800 },
      { monthId: month.id, section: Section.EXPENSE, columnId: fix.id, label: "Miete", amount: 850 },
      { monthId: month.id, section: Section.EXPENSE, columnId: abos.id, label: "Netflix", amount: 13.99 },
      { monthId: month.id, section: Section.EXPENSE, columnId: food.id, label: "Lebensmittel", amount: 400 },
    ],
  });
  return { month, fix, food, abos };
}

const reload = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  otherHouseholdId = (await prisma.household.create({ data: { name: "Andere" } })).id;
});

describe("categorizeInbox", () => {
  it("assigns by plan entry, merchant list and income, and marks why", async () => {
    const { month, fix, food, abos } = await seedMarch();
    const rent = await tx("2026-03-01", -850, "Hausverwaltung Muster", { purpose: "Miete Maerz" });
    const netflix = await tx("2026-03-05", -13.99, "NETFLIX.COM");
    const rewe = await tx("2026-03-07", -43.17, "REWE Markt GmbH");
    const salary = await tx("2026-03-28", 2750, "Arbeitgeber AG");
    const unknown = await tx("2026-03-09", -7.5, "Kiosk am Eck");

    const moved = await categorizeInbox(prisma, householdId);
    expect(moved).toBe(4);

    expect(await reload(rent.id)).toMatchObject({ monthId: month.id, columnId: fix.id, autoReason: AutoReason.PLAN });
    expect(await reload(netflix.id)).toMatchObject({ columnId: abos.id, autoReason: AutoReason.PLAN });
    expect(await reload(rewe.id)).toMatchObject({ columnId: food.id, autoReason: AutoReason.MERCHANT_LIST });
    expect(await reload(salary.id)).toMatchObject({ section: Section.INCOME, autoReason: AutoReason.PLAN });
    expect(await reload(unknown.id)).toMatchObject({ monthId: null, autoReason: null });
    expect(await countInbox(householdId)).toBe(1);
  });

  it("marks bookings before the first budget month as reviewed, waits for missing later months", async () => {
    await seedMarch();
    const old = await tx("2025-11-12", -20, "Kiosk am Eck");
    const later = await tx("2026-05-02", -43.17, "REWE Markt GmbH");

    await categorizeInbox(prisma, householdId);

    expect(await reload(old.id)).toMatchObject({ ignored: true, autoReason: AutoReason.BEFORE_PLAN });
    expect(await reload(later.id)).toMatchObject({ ignored: false, monthId: null, autoReason: null });
  });

  it("does nothing without a plan", async () => {
    const old = await tx("2025-11-12", -20, "REWE");
    expect(await categorizeInbox(prisma, householdId)).toBe(0);
    expect(await reload(old.id)).toMatchObject({ ignored: false, autoReason: null });
  });

  it("never touches a manual decision or another household", async () => {
    const { month, food } = await seedMarch();
    await seedMarch(otherHouseholdId);
    // Netflix put into "Essen" by hand: stays there.
    const manual = await tx("2026-03-05", -13.99, "NETFLIX.COM", {
      monthId: month.id,
      section: Section.EXPENSE,
      columnId: food.id,
    });
    const foreign = await prisma.transaction.create({
      data: {
        householdId: otherHouseholdId,
        source: "BANK_SYNC",
        externalId: "x",
        bookingDate: new Date("2026-03-07T00:00:00Z"),
        amount: new Prisma.Decimal(-10),
        counterparty: "REWE",
      },
    });

    await categorizeInbox(prisma, householdId);

    expect(await reload(manual.id)).toMatchObject({ columnId: food.id, autoReason: null });
    expect(await reload(foreign.id)).toMatchObject({ monthId: null, autoReason: null });
  });

  it("clears the mark when someone decides by hand", async () => {
    const { abos } = await seedMarch();
    const rewe = await tx("2026-03-07", -43.17, "REWE Markt GmbH");
    await categorizeInbox(prisma, householdId);
    expect((await reload(rewe.id)).autoReason).toBe(AutoReason.MERCHANT_LIST);

    const result = await assignTransaction({
      householdId,
      transactionId: rewe.id,
      choice: { kind: "column", columnId: abos.id },
      learn: true,
    });
    expect(result.ok).toBe(true);
    expect(await reload(rewe.id)).toMatchObject({ columnId: abos.id, autoReason: null });

    await unassignTransaction(householdId, rewe.id);
    expect(await reload(rewe.id)).toMatchObject({ monthId: null, autoReason: null });
  });

  it("learns no rule from automatic guesses", async () => {
    await seedMarch();
    await tx("2026-03-07", -43.17, "REWE Markt GmbH");
    await categorizeInbox(prisma, householdId);
    expect(await prisma.categoryRule.count({ where: { householdId } })).toBe(0);
  });
});
