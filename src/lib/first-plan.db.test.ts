// The guided setup: writes the Monatsgrundlage once, always with Fixkosten,
// also without an income, and never over an existing plan. Synthetic data.

import { Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { createFirstPlan, loadSetupDefaults, needsSetup } from "@/lib/first-plan-db";
import { getOrCreateTemplate, loadMonthView } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const DEC = { year: 2026, month: 12 };
const shopping = { name: "Einkäufe", emoji: "🛒", estimate: { amount: 200, per: "month" as const } };

let householdId: string;
const scope = () => ({ householdId, userId: "u-test" });
const decemberView = async () => {
  const month = await prisma.month.findFirstOrThrow({ where: { householdId, ...DEC } });
  return loadMonthView(month.id);
};

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("createFirstPlan", () => {
  it("fills the Monatsgrundlage with Fixkosten first and creates the month from it", async () => {
    expect(await needsSetup(householdId)).toBe(true);
    const weekly = { name: "Essen gehen", emoji: null, estimate: { amount: 25, per: "week" as const } };
    expect(await createFirstPlan(scope(), { income: 2400, categories: [shopping, weekly] }, DEC)).toBe(true);

    const view = await decemberView();
    expect(view.income.map((e) => [e.label, e.amount])).toEqual([["Gehalt", 2400]]);
    expect(view.columns.map((c) => [c.name, c.emoji, c.fixed, c.budgetLimit])).toEqual([
      ["Fixkosten", null, true, null],
      ["Einkäufe", "🛒", false, 200],
      ["Essen gehen", null, false, 125], // December 2026 has 5 weeks
    ]);
    expect(await needsSetup(householdId)).toBe(false);
  });

  it("starts without a Monatsgrundlage: only Fixkosten, no income", async () => {
    expect(await createFirstPlan(scope(), { income: null, categories: [] }, DEC)).toBe(true);
    const view = await decemberView();
    expect(view.income).toEqual([]);
    expect(view.columns.map((c) => [c.name, c.fixed])).toEqual([["Fixkosten", true]]);
    expect(await needsSetup(householdId)).toBe(false);
  });

  it("never overwrites a plan, not even one made only of Richtwerte", async () => {
    const template = await getOrCreateTemplate(scope());
    await prisma.expenseColumn.create({ data: { monthId: template.id, name: "Essen", position: 1, budgetLimit: 300 } });
    expect(await needsSetup(householdId)).toBe(false);
    expect(await createFirstPlan(scope(), { income: 1, categories: [] }, DEC)).toBe(false);
    expect(await prisma.expenseColumn.count({ where: { monthId: template.id } })).toBe(2);

    await prisma.expenseColumn.deleteMany({ where: { monthId: template.id } });
    await prisma.entry.create({ data: { monthId: template.id, section: Section.INCOME, label: "Lohn", amount: 5 } });
    expect(await createFirstPlan(scope(), { income: 1, categories: [] }, DEC)).toBe(false);
  });
});

describe("loadSetupDefaults", () => {
  it("offers the categories left over and the salary, never a transfer between own accounts", async () => {
    const template = await getOrCreateTemplate(scope());
    await prisma.expenseColumn.create({ data: { monthId: template.id, name: "Hund", emoji: "🐶", position: 1 } });
    const user = await prisma.user.create({ data: { email: "a@example.invalid", passwordHash: "x" } });
    const own = "DE00500105170000000001";
    await prisma.bankConnection.create({
      data: {
        householdId,
        userId: user.id,
        aspspName: "Testbank",
        aspspCountry: "DE",
        sessionIdSealed: "x",
        validUntil: new Date("2027-06-01"),
        accounts: { create: { identificationHash: "h", uidSealed: "x", iban: own } },
      },
    });
    const row = (day: string, amount: number, purpose: string, iban: string | null) => ({
      householdId,
      source: "BANK_SYNC" as const,
      externalId: `${day}:${amount}`,
      bookingDate: new Date(day),
      amount,
      purpose,
      counterparty: "Muster GmbH",
      counterpartyIban: iban,
    });
    await prisma.transaction.createMany({
      data: [row("2026-11-28", 2150, "Gehalt November", null), row("2026-12-01", 3000, "Gehalt parken", own)],
    });

    expect(await loadSetupDefaults(householdId, new Date("2026-12-29"))).toEqual({
      salary: 2150,
      categories: [{ name: "Hund", emoji: "🐶", estimate: { amount: 0, per: "month" } }],
    });
  });
});
