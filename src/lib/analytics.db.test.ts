// The spending history reads expense bookings by the month they count for,
// keeps out ignored rows and foreign currencies, and takes the plan's
// categories from the selected month (or the latest before it). Synthetic data.

import { Section, TransactionSource } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { loadPlanCategories, loadSpendRows } from "@/lib/analytics-db";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let householdId: string;
let n = 0;

async function monthWith(year: number, month: number, columns: string[]) {
  const created = await prisma.month.create({ data: { householdId, year, month } });
  const ids: string[] = [];
  for (const [position, name] of columns.entries()) {
    ids.push((await prisma.expenseColumn.create({ data: { monthId: created.id, name, position } })).id);
  }
  return { id: created.id, columns: ids };
}

async function spend(
  monthId: string,
  columnId: string,
  date: string,
  amount: number,
  extra: { ignored?: boolean; currency?: string; counterparty?: string } = {},
) {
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
      ignored: extra.ignored ?? false,
      currency: extra.currency ?? "EUR",
      counterparty: extra.counterparty ?? "REWE Markt GmbH",
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("loadSpendRows", () => {
  it("returns the counting month, merchant and positive amounts", async () => {
    const jan = await monthWith(2027, 1, ["Fixkosten"]);
    const dec = await monthWith(2026, 12, ["Fixkosten", "Essen"]);
    await spend(jan.id, jan.columns[0], "2026-12-29", 800, { counterparty: "Vermieter" });
    await spend(dec.id, dec.columns[1], "2026-12-10", 40);
    await spend(dec.id, dec.columns[1], "2026-12-11", 99, { ignored: true });
    await spend(dec.id, dec.columns[1], "2026-12-12", 10, { currency: "USD" });

    const rows = await loadSpendRows(householdId, "2026-12-30", { year: 2026, month: 12 });
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.merchant === "Vermieter")).toMatchObject({ year: 2027, month: 1, amount: 800 });
    expect(rows.find((r) => r.category === "Essen")).toMatchObject({ amount: 40, merchantKey: "rewe", fixed: false });
  });

  it("marks bookings of the locked Fixkosten category", async () => {
    const dec = await monthWith(2026, 12, ["Fixkosten"]);
    await prisma.expenseColumn.update({ where: { id: dec.columns[0] }, data: { fixed: true } });
    await spend(dec.id, dec.columns[0], "2026-12-03", 9, { counterparty: "Amazon Prime" });
    const rows = await loadSpendRows(householdId, "2026-12-18", { year: 2026, month: 12 });
    expect(rows).toEqual([expect.objectContaining({ fixed: true, amount: 9 })]);
  });

  it("leaves out bookings older than the longest range and the weeks", async () => {
    const old = await monthWith(2025, 12, ["Essen"]);
    await spend(old.id, old.columns[0], "2025-12-10", 40);
    expect(await loadSpendRows(householdId, "2026-12-18", { year: 2026, month: 12 })).toEqual([]);
  });
});

describe("loadPlanCategories", () => {
  it("uses the latest month up to the selected one, in plan order", async () => {
    await monthWith(2026, 11, ["Fixkosten", "Essen"]);
    await monthWith(2027, 1, ["Neu"]);
    const plan = await loadPlanCategories(householdId, { year: 2026, month: 12 });
    expect(plan.map((c) => c.name)).toEqual(["Fixkosten", "Essen"]);
  });
});
