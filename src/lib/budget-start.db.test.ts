// Start point: bookings before it leave the inbox, history stays, the
// opening balance is suggested from the bank. All data is synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { categorizeInbox } from "@/lib/transactions";
import { monthKey } from "@/lib/month";
import { loadMonthChain } from "@/lib/month-chain";
import { resetDatabase } from "@/test/db";

import { loadStartSettings } from "./budget-start-db";

const GIRO = "DE00100000000000009333";
let householdId: string;
let seq = 0;

async function tx(date: string, amount: number, counterparty: string, purpose: string) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      account: GIRO,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      purpose,
    },
  });
}

const reload = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDatabase();
  const user = await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } });
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  await prisma.membership.create({ data: { userId: user.id, householdId, role: "OWNER" } });
  const connection = await prisma.bankConnection.create({
    data: { householdId, userId: user.id, aspspName: "DKB", aspspCountry: "DE", sessionIdSealed: "x", validUntil: new Date("2027-06-01") },
  });
  await prisma.bankAccount.create({
    data: {
      connectionId: connection.id,
      identificationHash: "h-giro",
      uidSealed: "x",
      iban: GIRO,
      name: "Girokonto",
      balance: new Prisma.Decimal(1000),
      balanceAt: new Date("2026-11-20T10:00:00Z"),
    },
  });
  for (const m of [10, 11]) {
    const month = await prisma.month.create({ data: { householdId, year: 2026, month: m } });
    await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Essen", position: 0 } });
    await prisma.entry.create({ data: { monthId: month.id, section: Section.INCOME, label: "Gehalt", amount: 2000 } });
  }
});

describe("budget start point", () => {
  it("sets bookings before the start aside, salary included", async () => {
    const oct = await prisma.month.findFirstOrThrow({ where: { month: 10 } });
    const coffee = await tx("2026-10-15", -4.5, "Café Muster", "Kaffee");
    const salary = await tx("2026-10-30", 2000, "Muster GmbH", "Gehalt Oktober");
    const rent = await tx("2026-11-03", -800, "Hausverwaltung Muster", "Miete");
    // Already sorted into October before the start point was set: history stays.
    const old = await tx("2026-10-05", -20, "Kino Muster", "Kino");
    await prisma.transaction.update({ where: { id: old.id }, data: { monthId: oct.id, section: Section.INCOME } });

    await prisma.household.update({
      where: { id: householdId },
      data: { startYear: 2026, startMonth: 11, openingBalance: new Prisma.Decimal(100) },
    });
    await categorizeInbox(prisma, householdId);

    expect(await reload(coffee.id)).toMatchObject({ ignored: true, autoReason: "BEFORE_PLAN", monthId: null });
    // Month-end salary counts for the next month (salary-month.ts): the
    // salary of 30.10. pays November, the first month of the plan.
    const nov = await prisma.month.findFirstOrThrow({ where: { month: 11 } });
    expect(await reload(salary.id)).toMatchObject({ ignored: false, monthId: nov.id, section: Section.INCOME });
    expect((await reload(rent.id)).ignored).toBe(false);
    expect(await reload(old.id)).toMatchObject({ monthId: oct.id });

    // The chain opens November clean: the opening balance is no income.
    const chain = await loadMonthChain(householdId);
    expect(chain.get(monthKey(2026, 11))).toMatchObject({ carry: 0, carryIsOpening: true });
    expect(chain.get(monthKey(2026, 10))).toMatchObject({ beforeStart: true });

    // Suggestion: 1.000 € today, −800 € since 1.11.; the salary of 30.10.
    // already counts as November's income, so it leaves the opening balance.
    const settings = await loadStartSettings(prisma, householdId);
    const novOption = settings.options.find((o) => o.month === 11);
    expect(novOption?.suggestion).toEqual({ atStart: 1800, countedLater: 2000, amount: -200 });
  });
});
