// Plan entries know whether they are paid: transactions link to the entry
// they pay, rent paid early counts for the month it is due in, and a salary
// moved to the next month becomes part of the rule. All data is synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { linkEntries } from "@/lib/entry-links";
import { getOrCreateTemplate, importMonthFromTemplate, loadMonthChain, monthKey } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { assignTransaction, categorizeInbox, unassignTransaction } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let householdId: string;
let seq = 0;
const scope = () => ({ householdId, userId: "u-test" });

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

describe("rent paid early", () => {
  it("counts for the month it is due in", async () => {
    await seedMonth(2026, 12);
    const jan = await seedMonth(2027, 1);
    const rent = await tx("2026-12-30", -850, "Hausverwaltung Muster", "Miete Januar");

    await categorizeInbox(prisma, householdId);
    expect(await reload(rent.id)).toMatchObject({ monthId: jan.month.id, columnId: jan.fix.id, entryId: jan.rent.id });
  });

  it("waits in the inbox while the due month does not exist, judged by the Vorlage", async () => {
    // The Vorlage knows the rent is due on the 1st.
    const template = await getOrCreateTemplate(scope());
    // A new Vorlage starts with one column, "Fixkosten".
    const tFix = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: template.id } });
    await prisma.entry.create({
      data: { monthId: template.id, section: Section.EXPENSE, columnId: tFix.id, label: "Miete", amount: 850, dueDay: 1 },
    });
    await importMonthFromTemplate(scope(), 2026, 12);
    const rent = await tx("2026-12-30", -850, "Hausverwaltung Muster", "Miete Januar");

    await categorizeInbox(prisma, householdId);
    expect((await reload(rent.id)).monthId).toBeNull();

    const jan = await importMonthFromTemplate(scope(), 2027, 1);
    await categorizeInbox(prisma, householdId);
    const after = await reload(rent.id);
    expect(after.monthId).toBe(jan.id);
    expect(after.entryId).not.toBeNull();
  });

  it("a manual assignment without a month uses the due month", async () => {
    await seedMonth(2026, 12);
    const jan = await seedMonth(2027, 1);
    const rent = await tx("2026-12-29", -850, "Hausverwaltung Muster", "Miete");
    const result = await assignTransaction({
      householdId,
      transactionId: rent.id,
      choice: { kind: "column", columnId: jan.fix.id },
      learn: true,
    });
    expect(result.ok).toBe(true);
    expect(await reload(rent.id)).toMatchObject({ monthId: jan.month.id, entryId: jan.rent.id });
  });
});

describe("salary for the next month", () => {
  it("learns the offset from a manual assignment and applies it from the 15th on", async () => {
    await seedMonth(2026, 12);
    const jan = await seedMonth(2027, 1);
    const feb = await seedMonth(2027, 2);
    const dec = await tx("2026-12-28", 2812, "Arbeitgeber Beispiel", "Lohn");

    await assignTransaction({
      householdId,
      transactionId: dec.id,
      choice: { kind: "section", section: "INCOME" },
      month: { year: 2027, month: 1 },
      learn: true,
    });
    expect(await reload(dec.id)).toMatchObject({ monthId: jan.month.id, entryId: jan.salary.id });
    const rule = await prisma.categoryRule.findFirstOrThrow({ where: { householdId } });
    expect(rule.monthOffset).toBe(1);

    const late = await tx("2027-01-27", 2812, "Arbeitgeber Beispiel", "Lohn");
    const early = await tx("2027-01-03", 150, "Arbeitgeber Beispiel", "Nachzahlung");
    await categorizeInbox(prisma, householdId);
    expect((await reload(late.id)).monthId).toBe(feb.month.id);
    expect((await reload(early.id)).monthId).toBe(jan.month.id);
  });
});

describe("month-end salary", () => {
  it("counts for the next month once this month's salary is in, also when placed before", async () => {
    const oct = await prisma.month.create({ data: { householdId, year: 2026, month: 10 } });
    const nov = await seedMonth(2026, 11);
    const dec = await seedMonth(2026, 12);
    // Placed by the old rules: each salary in its booking month.
    const octSalary = await tx("2026-10-30", 2750, "Arbeitgeber Beispiel", "Lohn Oktober");
    const novSalary = await tx("2026-11-30", 2810, "Arbeitgeber Beispiel", "Lohn November");
    await prisma.transaction.update({ where: { id: octSalary.id }, data: { monthId: oct.id, section: Section.INCOME, autoReason: "PLAN" } });
    await prisma.transaction.update({ where: { id: novSalary.id }, data: { monthId: nov.month.id, section: Section.INCOME, autoReason: "PLAN" } });

    await categorizeInbox(prisma, householdId);
    // October plans no salary: the one of 30.10. pays November, so the one
    // of 30.11. pays December.
    expect(await reload(octSalary.id)).toMatchObject({ monthId: nov.month.id, entryId: nov.salary.id });
    expect(await reload(novSalary.id)).toMatchObject({ monthId: dec.month.id, entryId: dec.salary.id });
  });

  it("never moves a manual decision and learns to keep it in its month", async () => {
    const nov = await seedMonth(2026, 11);
    await seedMonth(2026, 12);
    await tx("2026-11-03", 2800, "Arbeitgeber Beispiel", "Lohn");
    const late = await tx("2026-11-29", 2800, "Arbeitgeber Beispiel", "Lohn");
    await categorizeInbox(prisma, householdId);
    await assignTransaction({
      householdId,
      transactionId: late.id,
      choice: { kind: "section", section: "INCOME" },
      month: { year: 2026, month: 11 },
      learn: true,
    });
    await categorizeInbox(prisma, householdId);
    expect((await reload(late.id)).monthId).toBe(nov.month.id);
    expect((await prisma.categoryRule.findFirstOrThrow({ where: { householdId } })).monthOffset).toBe(-1);
  });
});

describe("carry-over from actuals", () => {
  it("uses the actual rest of closed months with bank data only", async () => {
    const nov = await seedMonth(2026, 11); // plan rest 2800 - 850 = 1950
    await seedMonth(2026, 12);
    await seedMonth(2027, 1);
    await tx("2026-11-27", 2700, "Arbeitgeber Beispiel", "Gehalt");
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
