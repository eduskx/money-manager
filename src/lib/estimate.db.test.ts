// Automatic Richtwerte follow the last weeks' spending of their category
// (by name, across months); copies of a weekly Richtwert get the target
// month's plan. Synthetic data.

import { Section, TransactionSource } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { refreshAutoEstimates } from "@/lib/estimate-db";
import { createMonth } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let householdId: string;
const today = new Date("2026-12-18T10:00:00Z");

async function month(year: number, m: number, estimate: { weekly: number | null; limit: number; auto: boolean }) {
  const created = await prisma.month.create({ data: { householdId, year, month: m } });
  const column = await prisma.expenseColumn.create({
    data: {
      monthId: created.id,
      name: "Essen",
      budgetLimit: estimate.limit,
      estimateWeekly: estimate.weekly,
      estimateAuto: estimate.auto,
      emoji: "🛒",
    },
  });
  return { month: created, column };
}

let n = 0;
async function spend(monthId: string, columnId: string, date: string, amount: number) {
  await prisma.transaction.create({
    data: {
      householdId,
      source: TransactionSource.MANUAL,
      externalId: `t${n++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: -amount,
      monthId,
      section: Section.EXPENSE,
      columnId,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("refreshAutoEstimates", () => {
  it("sets the running month's weekly Richtwert to the average, past months stay", async () => {
    const nov = await month(2026, 11, { weekly: 90, limit: 385.71, auto: true });
    const dec = await month(2026, 12, { weekly: 90, limit: 398.57, auto: true });
    // Four complete weeks: 80 + 100 + 70 + 90 = 340 → 85 per week.
    await spend(nov.month.id, nov.column.id, "2026-11-16", 80);
    await spend(nov.month.id, nov.column.id, "2026-11-24", 100);
    await spend(dec.month.id, dec.column.id, "2026-12-01", 70);
    await spend(dec.month.id, dec.column.id, "2026-12-09", 90);
    await spend(dec.month.id, dec.column.id, "2026-12-15", 500); // running week, not counted

    expect(await refreshAutoEstimates(prisma, householdId, today)).toBe(1);
    const updated = await prisma.expenseColumn.findUniqueOrThrow({ where: { id: dec.column.id } });
    expect(Number(updated.estimateWeekly)).toBe(85);
    expect(Number(updated.budgetLimit)).toBe(376.43); // 85 × 31 / 7
    const past = await prisma.expenseColumn.findUniqueOrThrow({ where: { id: nov.column.id } });
    expect(Number(past.estimateWeekly)).toBe(90);
  });

  it("leaves Richtwerte without auto or with too little history alone", async () => {
    const dec = await month(2026, 12, { weekly: null, limit: 300, auto: true });
    await spend(dec.month.id, dec.column.id, "2026-12-09", 90);
    expect(await refreshAutoEstimates(prisma, householdId, today)).toBe(0);
  });
});

describe("createMonth with a weekly Richtwert", () => {
  it("copies the weekly amount, auto flag and emoji, with the new month's plan", async () => {
    await month(2026, 12, { weekly: 90, limit: 398.57, auto: true });
    const feb = await createMonth({ householdId, userId: "u-test" }, 2027, 2);
    const column = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: feb.id } });
    expect(Number(column.estimateWeekly)).toBe(90);
    expect(Number(column.budgetLimit)).toBe(360); // 90 × 28 / 7
    expect(column).toMatchObject({ estimateAuto: true, emoji: "🛒" });
  });
});
