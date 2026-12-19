// "Übrig vom Kontostand": balance of budget accounts, next month's salary
// held aside. All data is synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

import { loadBalanceBasis } from "./balance-left-db";

let householdId: string;
let connectionId: string;
let monthId: string;
let salaryId: string;
let seq = 0;

async function tx(date: string, amount: number, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      account: "DE00100000000000009333",
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty: "Muster GmbH",
      purpose: "Gehalt",
      ...extra,
    },
  });
}

async function account(role: "BUDGET" | "SAVINGS", balance: number | null, hash: string) {
  await prisma.bankAccount.create({
    data: {
      connectionId,
      identificationHash: hash,
      uidSealed: "x",
      role,
      balance: balance === null ? null : new Prisma.Decimal(balance),
      balanceAt: balance === null ? null : new Date("2026-12-19T10:00:00Z"),
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  const user = await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } });
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  await prisma.membership.create({ data: { userId: user.id, householdId, role: "OWNER" } });
  connectionId = (
    await prisma.bankConnection.create({
      data: { householdId, userId: user.id, aspspName: "DKB", aspspCountry: "DE", sessionIdSealed: "x", validUntil: new Date("2027-06-01") },
    })
  ).id;
  monthId = (await prisma.month.create({ data: { householdId, year: 2026, month: 12 } })).id;
  salaryId = (
    await prisma.entry.create({ data: { monthId, section: Section.INCOME, label: "Gehalt", amount: 2000 } })
  ).id;
});

const DEC = { year: 2026, month: 12 };

describe("loadBalanceBasis", () => {
  it("is null without a budget account balance", async () => {
    await account("BUDGET", null, "a");
    await account("SAVINGS", 5000, "b");
    expect(await loadBalanceBasis(prisma, householdId, monthId, DEC)).toBeNull();
  });

  it("sums budget accounts only and holds the month-end salary for January aside", async () => {
    await account("BUDGET", 600, "a");
    await account("BUDGET", 14.83, "c");
    await account("SAVINGS", 5000, "b");
    const jan = await prisma.month.create({ data: { householdId, year: 2027, month: 1 } });
    const janSalary = await prisma.entry.create({ data: { monthId: jan.id, section: Section.INCOME, label: "Gehalt", amount: 2000 } });
    // Counts for January (salary-month.ts): on the account, but next month's.
    await tx("2026-12-30", 2000, { monthId: jan.id, section: Section.INCOME, entryId: janSalary.id });
    // Earlier in the month: it pays this month.
    await tx("2026-12-04", 63.2, { monthId, section: Section.INCOME, entryId: salaryId });
    // Counted in December, or typed by hand: not held.
    await tx("2026-12-29", 50, { monthId, section: Section.INCOME, counterparty: "Oma", purpose: "Geschenk" });
    await tx("2026-12-28", 80, { monthId: jan.id, section: Section.INCOME, source: "MANUAL" });

    expect(await loadBalanceBasis(prisma, householdId, monthId, DEC)).toMatchObject({ balance: 614.83, held: 2000 });
  });

  it("holds month-end salary that waits in the inbox for a January not created yet", async () => {
    await account("BUDGET", 614.83, "a");
    const template = await prisma.month.create({ data: { householdId, isTemplate: true } });
    await prisma.entry.create({ data: { monthId: template.id, section: Section.INCOME, label: "Gehalt", amount: 2000 } });
    await tx("2026-12-30", 2000);
    // A small refund in the inbox counts for December once sorted.
    await tx("2026-12-30", 12.5, { counterparty: "Shop", purpose: "Erstattung" });

    expect(await loadBalanceBasis(prisma, householdId, monthId, DEC)).toMatchObject({ held: 2000 });
  });
});
