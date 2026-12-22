// Week plans count the same bookings as the month's actuals. All data is synthetic.

import { Section, type Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { loadMonthActuals } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

import { loadWeekPlans } from "./week-plan-db";

const DEC = { year: 2026, month: 12 };
let householdId: string;
let monthId: string;
let seq = 0;

const column = (name: string, data: Partial<Prisma.ExpenseColumnUncheckedCreateInput>) =>
  prisma.expenseColumn.create({ data: { monthId, name, position: seq++, ...data } });

const spend = (columnId: string, date: string, amount: number, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) =>
  prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `w${seq++}`,
      account: "DE00100000000000009333",
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: -amount,
      counterparty: "Muster Markt",
      purpose: "Einkauf",
      monthId,
      section: Section.EXPENSE,
      columnId,
      ...extra,
    },
  });

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  monthId = (await prisma.month.create({ data: { householdId, ...DEC } })).id;
});

describe("loadWeekPlans", () => {
  it("plans only weekly Richtwerte and agrees with the month's actuals", async () => {
    const food = await column("Einkäufe", { budgetLimit: 300, estimateWeekly: 60 });
    const fun = await column("Luxus", { budgetLimit: 100 });
    const empty = await column("Leer", { budgetLimit: 0, estimateWeekly: 0 });
    await spend(food.id, "2026-12-04", 78);
    await spend(food.id, "2026-12-19", 81);
    await spend(food.id, "2026-12-21", 20);
    await spend(food.id, "2026-12-21", 5.5);
    await spend(food.id, "2026-12-20", 999, { ignored: true });
    await spend(food.id, "2026-12-20", 999, { currency: "USD" });
    await spend(fun.id, "2026-12-20", 30);

    const plans = await loadWeekPlans(prisma, monthId, DEC, "2026-12-22");
    expect(Object.keys(plans)).toEqual([food.id]);
    expect(plans[food.id]).toMatchObject({ weekly: 60, spent: 184.5, reserved: 94.5 });
    expect((await loadMonthActuals(monthId)).byColumn[food.id]).toBe(184.5);
    expect(plans[empty.id]).toBeUndefined();
  });
});
