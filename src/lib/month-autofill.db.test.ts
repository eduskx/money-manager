// Months that fill themselves (T4) against a real database. Synthetic data.

import { Section } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { loadMonthView } from "@/lib/month";
import { fillDueMonths, fillsItselfOn, keepDeleted, monthsDue } from "@/lib/month-autofill";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let householdId: string;

const until = async () => (await prisma.household.findUniqueOrThrow({ where: { id: householdId } })).autoMonthUntil;
const fill = async (day: string) =>
  fillDueMonths({ householdId, userId: "u" }, await until(), new Date(`${day}T10:00:00Z`));
const get = (year: number, month: number) => prisma.month.findFirst({ where: { householdId, year, month } });
const keys = async () =>
  (await prisma.month.findMany({ where: { householdId, isTemplate: false }, orderBy: [{ year: "asc" }, { month: "asc" }] })).map(
    (m) => `${m.year}-${m.month}`,
  );

async function plan(at: { year: number; month: number } | null, salary: number, columns: string[]) {
  return prisma.month.create({
    data: {
      householdId,
      isTemplate: at === null,
      ...at,
      columns: { create: columns.map((name, position) => ({ name, position })) },
      entries: { create: [{ section: Section.INCOME, label: "Gehalt", amount: salary }] },
    },
    include: { columns: true },
  });
}

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("monthsDue", () => {
  it("adds the next month in the last 7 days", () => {
    expect(monthsDue("2026-12-24")).toEqual([{ year: 2026, month: 12 }]);
    expect(monthsDue("2026-12-25")).toEqual([{ year: 2026, month: 12 }, { year: 2027, month: 1 }]);
    expect(monthsDue("2027-02-22")).toHaveLength(2);
  });
});

describe("fillsItselfOn", () => {
  it("names the day a coming month fills itself", () => {
    expect(fillsItselfOn({ year: 2027, month: 1 }, 202612, "2026-12-23")).toBe("2026-12-25");
    expect(fillsItselfOn({ year: 2027, month: 3 }, null, "2026-12-23")).toBe("2027-02-22");
  });

  it("promises nothing for a deleted, running or past month", () => {
    expect(fillsItselfOn({ year: 2027, month: 1 }, 202701, "2026-12-23")).toBeNull();
    expect(fillsItselfOn({ year: 2026, month: 12 }, null, "2026-12-23")).toBeNull();
    expect(fillsItselfOn({ year: 2026, month: 10 }, null, "2026-12-23")).toBeNull();
  });
});

describe("fillDueMonths", () => {
  it("fills from the Monatsgrundlage, not from the month before", async () => {
    await plan(null, 2000, ["Fixkosten"]);
    await plan({ year: 2026, month: 12 }, 2500, ["Fixkosten", "Auto"]);
    await fill("2026-12-22");
    expect(await keys()).toEqual(["2026-12"]);
    await fill("2026-12-25");
    const jan = await get(2027, 1);
    const view = await loadMonthView(jan!.id);
    expect(view.income.map((e) => e.amount)).toEqual([2000]);
    expect(jan!.autoFilled).toBe(true);
    expect((await get(2026, 12))!.autoFilled).toBe(false);
  });

  it("never brings a deleted month back", async () => {
    await plan(null, 2000, ["Fixkosten"]);
    await fill("2026-12-28");
    expect(await keys()).toEqual(["2026-12", "2027-1"]);
    await prisma.month.deleteMany({ where: { householdId, year: 2027 } });
    await fill("2026-12-29");
    await fill("2027-01-03");
    expect(await keys()).toEqual(["2026-12"]);
    await fill("2027-02-01");
    expect(await keys()).toEqual(["2026-12", "2027-2"]);
  });

  it("respects a next month created and deleted by hand before it was due", async () => {
    await plan(null, 2000, ["Fixkosten"]);
    await fill("2026-12-10");
    await keepDeleted(householdId, { year: 2027, month: 1 }, new Date("2026-12-10T10:00:00Z"));
    await fill("2026-12-28");
    expect(await keys()).toEqual(["2026-12"]);
  });

  it("copies the month before without a Monatsgrundlage and leaves a new household alone", async () => {
    await fill("2026-12-28");
    expect(await keys()).toEqual([]);
    expect(await until()).toBeNull();
    await plan({ year: 2026, month: 11 }, 1800, ["Fixkosten"]);
    await fill("2026-12-10");
    const dec = await get(2026, 12);
    expect((await loadMonthView(dec!.id)).income.map((e) => e.amount)).toEqual([1800]);
    expect(dec!.autoFilled).toBe(false);
  });

  it("survives two visits at once", async () => {
    await plan(null, 2000, ["Fixkosten"]);
    await Promise.all([fill("2026-12-10"), fill("2026-12-10")]);
    expect(await keys()).toEqual(["2026-12"]);
  });
});
