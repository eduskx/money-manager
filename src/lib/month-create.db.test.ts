// New months copy the Monatsgrundlage (template); the month before is the
// source only while it is empty. The preview shows the same plan without
// writing it. The guided first plan fills the template once. Synthetic data.

import { Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { createFirstPlan, createMonth, getOrCreateTemplate, loadMonthPreview, loadMonthView, totalsOfView } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let householdId: string;
const scope = () => ({ householdId, userId: "u-test" });

async function seedTemplate() {
  const template = await getOrCreateTemplate(scope());
  await prisma.entry.create({ data: { monthId: template.id, section: Section.INCOME, label: "Standard", amount: 1000 } });
  return template;
}

async function seedMonth(year: number, month: number, salary: number) {
  const m = await prisma.month.create({ data: { householdId, year, month } });
  const col = await prisma.expenseColumn.create({
    data: { monthId: m.id, name: "Essen", position: 0, budgetLimit: 400 },
  });
  await prisma.entry.create({ data: { monthId: m.id, section: Section.INCOME, label: "Gehalt", amount: salary } });
  await prisma.entry.create({
    data: { monthId: m.id, section: Section.EXPENSE, columnId: col.id, label: "Miete", amount: 850, dueDay: 1, matchKey: "haus" },
  });
  return m;
}

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("createMonth", () => {
  it("copies the latest earlier month while the Monatsgrundlage is empty, with limits, due days and keys", async () => {
    await getOrCreateTemplate(scope());
    await seedMonth(2026, 10, 2000);
    await seedMonth(2026, 11, 2500);

    const jan = await createMonth(scope(), 2027, 1);
    const view = await loadMonthView(jan.id);
    expect(view.income.map((e) => [e.label, e.amount])).toEqual([["Gehalt", 2500]]);
    expect(view.columns).toHaveLength(1);
    expect(view.columns[0]).toMatchObject({ name: "Essen", budgetLimit: 400 });
    expect(view.columns[0].entries[0]).toMatchObject({ label: "Miete", amount: 850, dueDay: 1 });
    const copied = await prisma.entry.findFirstOrThrow({ where: { monthId: jan.id, label: "Miete" } });
    expect(copied.matchKey).toBe("haus");
  });

  it("uses the Monatsgrundlage, whatever the months before look like", async () => {
    await seedTemplate();
    await seedMonth(2026, 11, 2500);

    const dec = await createMonth(scope(), 2026, 12);
    expect((await loadMonthView(dec.id)).income.map((e) => e.label)).toEqual(["Standard"]);
  });

  it("returns an existing month unchanged", async () => {
    const nov = await seedMonth(2026, 11, 2500);
    expect((await createMonth(scope(), 2026, 11)).id).toBe(nov.id);
    expect(await prisma.entry.count({ where: { monthId: nov.id } })).toBe(2);
  });
});

describe("loadMonthPreview", () => {
  it("shows exactly the plan the month gets, and writes nothing", async () => {
    const template = await seedTemplate();
    const [fixed] = await Promise.all([
      prisma.expenseColumn.create({ data: { monthId: template.id, name: "Verträge", position: 5, fixed: true } }),
      prisma.expenseColumn.create({
        data: { monthId: template.id, name: "Essen", position: 6, budgetLimit: 400, estimateWeekly: 100 },
      }),
    ]);
    const entry = (label: string, amount: number, extra = {}) => ({
      monthId: template.id, section: Section.EXPENSE, columnId: fixed.id, label, amount, ...extra,
    });
    await prisma.entry.createMany({
      data: [
        entry("Miete", 800),
        entry("Versicherung", 90, { repeatMonths: 12, dueMonth: 4 }),
        entry("Rate", 50, { installmentCount: 3, installmentFromYear: 2027, installmentFromMonth: 2 }),
        { monthId: template.id, section: Section.RUECKLAGE, label: "Urlaub", amount: 60 },
      ],
    });

    // April 2027: yearly charge due, last installment, 5 weeks.
    const april = await loadMonthPreview(householdId, 2027, 4);
    expect(april!.columns.find((c) => c.name === "Verträge")!.plan).toBe(940);
    expect(april!.columns.find((c) => c.name === "Essen")!.plan).toBe(500);
    // May: neither of them, 4 weeks.
    const may = await loadMonthPreview(householdId, 2027, 5);
    expect(may!.columns.find((c) => c.name === "Verträge")!.plan).toBe(800);
    expect(may!.columns.find((c) => c.name === "Essen")!.plan).toBe(400);
    expect(await prisma.month.count({ where: { householdId, isTemplate: false } })).toBe(0);

    for (const [month, preview] of [[4, april], [5, may]] as const) {
      const created = await createMonth(scope(), 2027, month);
      expect(totalsOfView(await loadMonthView(created.id))).toEqual(preview!.totals);
    }
  });

  it("names the month it copies while the Monatsgrundlage is empty, null without any plan", async () => {
    await getOrCreateTemplate(scope());
    expect(await loadMonthPreview(householdId, 2027, 2)).toBeNull();
    await seedMonth(2026, 11, 2500);
    expect(await loadMonthPreview(householdId, 2027, 2)).toMatchObject({
      copiedFrom: { year: 2026, month: 11 },
      totals: { income: 2500, ausgaben: 400 },
    });
  });
});

describe("createFirstPlan", () => {
  const plan = {
    income: { label: "Gehalt", amount: 2400 },
    categories: [
      { name: "Fixkosten", budgetLimit: null },
      { name: "Lebensmittel", budgetLimit: 350 },
    ],
  };

  it("fills the standard plan and creates the first month from it", async () => {
    expect(await createFirstPlan(scope(), plan, { year: 2026, month: 12 })).toBe(true);
    const dec = await prisma.month.findFirstOrThrow({ where: { householdId, year: 2026, month: 12 } });
    const view = await loadMonthView(dec.id);
    expect(view.income.map((e) => [e.label, e.amount])).toEqual([["Gehalt", 2400]]);
    expect(view.columns.map((c) => [c.name, c.budgetLimit])).toEqual([
      ["Fixkosten", null],
      ["Lebensmittel", 350],
    ]);
  });

  it("never overwrites a household that already has a plan", async () => {
    await seedMonth(2026, 11, 2500);
    expect(await createFirstPlan(scope(), plan, { year: 2026, month: 12 })).toBe(false);
    expect(await prisma.month.count({ where: { householdId, isTemplate: false } })).toBe(1);

    await prisma.month.deleteMany({ where: { householdId, isTemplate: false } });
    await seedTemplate();
    expect(await createFirstPlan(scope(), plan, { year: 2026, month: 12 })).toBe(false);
  });
});
