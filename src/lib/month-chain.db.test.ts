// What the running month passes on: the hero's number plus unspent Richtwerte.
// All data is synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { monthKey } from "@/lib/month";
import { loadMonthChain, loadMonthKeys } from "@/lib/month-chain";
import { leftOfMonth, loadMonthMoney } from "@/lib/month-money";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const NOW = new Date("2026-12-26T12:00:00Z");

let householdId: string;
let userId: string;
let decId: string;
let rentId: string;
let seq = 0;

const tx = (date: string, amount: number, section: Section, columnId?: string) =>
  prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      monthId: decId,
      section,
      columnId,
    },
  });

const connectBank = (balance: number) =>
  prisma.bankConnection.create({
    data: {
      householdId,
      userId,
      aspspName: "DKB",
      aspspCountry: "DE",
      sessionIdSealed: "x",
      validUntil: new Date("2027-06-01"),
      accounts: { create: { identificationHash: "a", uidSealed: "x", balance, balanceAt: NOW } },
    },
  });

beforeEach(async () => {
  await resetDatabase();
  userId = (await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } })).id;
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  // December plans its rent, but no income: the salary exists only as a booking.
  const dec = await prisma.month.create({
    data: { householdId, year: 2026, month: 12, columns: { create: [{ name: "Fixkosten", position: 0 }, { name: "Luxus", position: 1 }] } },
    include: { columns: { orderBy: { position: "asc" } } },
  });
  decId = dec.id;
  rentId = dec.columns[0].id;
  await prisma.entry.create({ data: { monthId: decId, section: Section.EXPENSE, columnId: rentId, label: "Miete", amount: 1000 } });
  await prisma.month.create({ data: { householdId, year: 2027, month: 1 } });
  await prisma.month.create({ data: { householdId, year: 2026, month: 11, entries: { create: { section: Section.INCOME, label: "Rest", amount: 50 } } } });
});

async function bookDecember() {
  await tx("2026-11-30", 2300, Section.INCOME);
  await tx("2026-12-03", -900, Section.EXPENSE, rentId);
}

const january = async (now = NOW) => (await loadMonthChain(householdId, true, now)).get(monthKey(2027, 1));

describe("carry of the running month", () => {
  it("counts a salary that is only a booking, not a plan entry", async () => {
    await bookDecember();
    // 50 carried in + 2300 − 1000 rent (100 of it still open).
    expect(await january()).toMatchObject({ carry: 1350, carryIsToday: true, carryIsActual: false });
  });

  it("is the hero's number, counted from the account balance", async () => {
    await bookDecember();
    await connectBank(672.26);
    const jan = await january();
    expect(jan?.carry).toBe(572.26);
    const dec = (await loadMonthChain(householdId, true, NOW)).get(monthKey(2026, 12));
    const money = await loadMonthMoney(householdId, decId, 2026, 12, "2026-12-26");
    expect(leftOfMonth(money, dec!.carry).free).toBe(jan?.carry);
  });

  it("adds what a Richtwert still reserves, but no open fixed costs", async () => {
    const food = await prisma.expenseColumn.create({ data: { monthId: decId, name: "Einkäufe", position: 2, budgetLimit: 300 } });
    await bookDecember();
    await tx("2026-12-05", -297.84, Section.EXPENSE, food.id);
    await connectBank(672.26);
    const money = await loadMonthMoney(householdId, decId, 2026, 12, "2026-12-26");
    // 100 € of the rent are still open and leave the account, the 2,16 € may stay.
    expect(leftOfMonth(money, 0)).toMatchObject({
      free: 570.1,
      unspent: [{ id: food.id, name: "Einkäufe", amount: 2.16 }],
      passesOn: 572.26,
    });
    expect((await january())?.carry).toBe(572.26);
  });

  it("switches to the bookings once the month is over", async () => {
    await bookDecember();
    await connectBank(672.26);
    expect(await january(new Date("2027-01-02T12:00:00Z"))).toMatchObject({ carry: 1450, carryIsActual: true, carryIsToday: false });
  });

  it("keeps the plan rest without any booking", async () => {
    expect(await january()).toMatchObject({ carry: -950, carryIsToday: false });
  });
});

it("lists the existing months without calculating them", async () => {
  expect((await loadMonthKeys(householdId)).sort()).toEqual(["2026-11", "2026-12", "2027-1"]);
});
