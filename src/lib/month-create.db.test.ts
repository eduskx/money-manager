// New months copy the previous month's plan; the standard plan (template)
// is the source only for the first month, a gap before every month, or when
// asked for. The guided first plan fills the standard plan once. Synthetic data.

import { Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { createFirstPlan, createMonth, getOrCreateTemplate, loadEmptyMonthOptions, loadMonthView } from "@/lib/month";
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
  it("copies the latest earlier month across a gap, with limits, due days and keys", async () => {
    await seedTemplate();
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

  it("uses the standard plan without an earlier month or when asked", async () => {
    await seedTemplate();
    await seedMonth(2026, 11, 2500);

    const oct = await createMonth(scope(), 2026, 10);
    expect((await loadMonthView(oct.id)).income.map((e) => e.label)).toEqual(["Standard"]);

    const dec = await createMonth(scope(), 2026, 12, "standard");
    expect((await loadMonthView(dec.id)).income.map((e) => e.label)).toEqual(["Standard"]);
  });

  it("returns an existing month unchanged", async () => {
    const nov = await seedMonth(2026, 11, 2500);
    expect((await createMonth(scope(), 2026, 11, "standard")).id).toBe(nov.id);
    expect(await prisma.entry.count({ where: { monthId: nov.id } })).toBe(2);
  });
});

describe("loadEmptyMonthOptions", () => {
  it("names the previous month with its totals and skips an empty standard plan", async () => {
    await getOrCreateTemplate(scope());
    await seedMonth(2026, 11, 2500);
    expect(await loadEmptyMonthOptions(householdId, 2027, 2)).toEqual({
      previous: { year: 2026, month: 11, income: 2500, ausgaben: 400, columns: 1 },
      standard: null,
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
