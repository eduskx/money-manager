// Plan entries know whether they are paid: transactions link to the entry
// they pay. Every booking counts for the calendar month it is dated in,
// except month-end salary, which counts for the next month that plans it.
// All data is synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { linkEntries } from "@/lib/entry-links";
import { monthKey } from "@/lib/month";
import { loadMonthChain } from "@/lib/month-chain";
import { prisma } from "@/lib/prisma";
import { assignTransaction, categorizeInbox, unassignTransaction } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let householdId: string;
let seq = 0;

async function tx(date: string, amount: number, counterparty: string, purpose: string | null = null) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      purpose,
    },
  });
}

/** A month with Fixkosten (Miete 850, due on the 1st) and income Gehalt. */
async function seedMonth(year: number, month: number) {
  const m = await prisma.month.create({ data: { householdId, year, month } });
  const fix = await prisma.expenseColumn.create({ data: { monthId: m.id, name: "Fixkosten", position: 0 } });
  const rent = await prisma.entry.create({
    data: { monthId: m.id, section: Section.EXPENSE, columnId: fix.id, label: "Miete", amount: 850, dueDay: 1 },
  });
  const salary = await prisma.entry.create({
    data: { monthId: m.id, section: Section.INCOME, label: "Gehalt", amount: 2800 },
  });
  return { month: m, fix, rent, salary };
}

const reload = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("linking transactions to entries", () => {
  it("links by label, learns the merchant and drops the link when the row moves", async () => {
    const dec = await seedMonth(2026, 12);
    const rent = await tx("2026-12-01", -850, "Hausverwaltung Muster", "Miete Dezember");

    await categorizeInbox(prisma, householdId);
    expect(await reload(rent.id)).toMatchObject({ monthId: dec.month.id, entryId: dec.rent.id });
    const learned = await prisma.entry.findUniqueOrThrow({ where: { id: dec.rent.id } });
    expect(learned.matchKey).toBe("hausverwaltung muster");

    await unassignTransaction(householdId, rent.id);
    expect((await reload(rent.id)).entryId).toBeNull();
  });

  it("drops a link when the transaction is moved to another column", async () => {
    const dec = await seedMonth(2026, 12);
    const other = await prisma.expenseColumn.create({ data: { monthId: dec.month.id, name: "Sonstiges", position: 1 } });
    const rent = await tx("2026-12-01", -850, "Hausverwaltung Muster", "Miete");
    await categorizeInbox(prisma, householdId);
    expect((await reload(rent.id)).entryId).toBe(dec.rent.id);

    await prisma.transaction.update({ where: { id: rent.id }, data: { columnId: other.id } });
    await linkEntries(prisma, householdId);
    expect((await reload(rent.id)).entryId).toBeNull();
  });
});

describe("counting month", () => {
  it("counts month-end salary for the next month, everything else for its own", async () => {
    const dec = await seedMonth(2026, 12);
    const jan = await seedMonth(2027, 1);
    const rent = await tx("2026-12-30", -850, "Hausverwaltung Muster", "Miete Januar");
    const salary = await tx("2026-12-30", 2800, "Arbeitgeber Beispiel", "Lohn");
    const gift = await tx("2026-12-30", 40, "Oma", "Geschenk");
    const midMonth = await tx("2026-12-15", 2800, "Arbeitgeber Beispiel", "Lohn");

    await categorizeInbox(prisma, householdId);
    expect(await reload(rent.id)).toMatchObject({ monthId: dec.month.id, entryId: dec.rent.id });
    expect(await reload(salary.id)).toMatchObject({ monthId: jan.month.id, entryId: jan.salary.id });
    // Not planned as income next month: stays in its calendar month.
    expect((await reload(gift.id)).monthId).not.toBe(jan.month.id);
    expect(await reload(midMonth.id)).toMatchObject({ monthId: dec.month.id, entryId: dec.salary.id });
  });

  it("lets month-end salary wait in the inbox while the next month does not exist", async () => {
    await seedMonth(2026, 12);
    const template = await prisma.month.create({ data: { householdId, isTemplate: true } });
    await prisma.entry.create({ data: { monthId: template.id, section: Section.INCOME, label: "Gehalt", amount: 2800 } });
    const salary = await tx("2026-12-30", 2800, "Arbeitgeber Beispiel", "Lohn");

    await categorizeInbox(prisma, householdId);
    expect(await reload(salary.id)).toMatchObject({ monthId: null, ignored: false });
  });

  it("a manual assignment without a month uses the month it counts for and learns no offset", async () => {
    await seedMonth(2026, 12);
    const jan = await seedMonth(2027, 1);
    const salary = await tx("2026-12-28", 2812, "Arbeitgeber Beispiel", "Lohn");
    await assignTransaction({
      householdId,
      transactionId: salary.id,
      choice: { kind: "section", section: "INCOME" },
      learn: true,
    });
    expect(await reload(salary.id)).toMatchObject({ monthId: jan.month.id, entryId: jan.salary.id });
    expect((await prisma.categoryRule.findFirstOrThrow({ where: { householdId } })).monthOffset).toBe(0);
  });

  it("moves automatic rows into the month they count for, never a manual decision", async () => {
    const nov = await seedMonth(2026, 11);
    const dec = await seedMonth(2026, 12);
    const auto = await tx("2026-11-30", 2810, "Arbeitgeber Beispiel", "Lohn November");
    const manual = await tx("2026-11-29", 2810, "Arbeitgeber Beispiel", "Lohn");
    // Placed by the strict calendar month of 2026-12-18.
    await prisma.transaction.update({ where: { id: auto.id }, data: { monthId: nov.month.id, section: Section.INCOME, autoReason: "PLAN" } });
    await prisma.transaction.update({ where: { id: manual.id }, data: { monthId: nov.month.id, section: Section.INCOME } });

    await categorizeInbox(prisma, householdId);
    expect(await reload(auto.id)).toMatchObject({ monthId: dec.month.id, entryId: dec.salary.id });
    expect((await reload(manual.id)).monthId).toBe(nov.month.id);
  });
});

describe("carry-over from actuals", () => {
  it("uses the actual rest of closed months with bank data only", async () => {
    const nov = await seedMonth(2026, 11); // plan rest 2800 - 850 = 1950
    await seedMonth(2026, 12);
    await seedMonth(2027, 1);
    await tx("2026-11-20", 2700, "Arbeitgeber Beispiel", "Gehalt");
    await tx("2026-11-01", -850, "Hausverwaltung Muster", "Miete");
    await tx("2026-11-10", -300, "REWE Markt GmbH");
    await categorizeInbox(prisma, householdId);
    // REWE has no column here: stays in the inbox and does not count.
    const rewe = await prisma.transaction.count({ where: { householdId, monthId: nov.month.id } });
    expect(rewe).toBe(2);

    const chain = await loadMonthChain(householdId, true, new Date("2026-12-17T12:00:00Z"));
    // November is closed and has bank data: 2700 - 850 = 1850 carried.
    expect(chain.get(monthKey(2026, 12))).toMatchObject({ carry: 1850, carryIsActual: true });
    // December is running: its plan rest goes on.
    expect(chain.get(monthKey(2027, 1))).toMatchObject({ carry: 1850 + 1950, carryIsActual: false });
  });
});
