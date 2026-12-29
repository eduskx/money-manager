// Bank account roles: a savings account leaves the budget, transfers to it
// are counted once on the budget side. All data is synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { loadBankSavings } from "@/lib/savings-bank";
import { categorizeInbox, loadMonthTransactions } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

import { setAccountRole } from "./account-roles";

const GIRO = "DE00100000000000009333";
const SAVINGS = "DE00100000000000001278";

let householdId: string;
let userId: string;
let seq = 0;

async function tx(account: string, date: string, amount: number, counterpartyIban: string | null, purpose: string) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      account,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty: "Erika Mustermann",
      counterpartyIban,
      purpose,
    },
  });
}

const reload = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDatabase();
  userId = (await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } })).id;
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  await prisma.membership.create({ data: { userId, householdId, role: "OWNER" } });
  const connection = await prisma.bankConnection.create({
    data: { householdId, userId, aspspName: "DKB", aspspCountry: "DE", sessionIdSealed: "x", validUntil: new Date("2027-06-01") },
  });
  await prisma.bankAccount.createMany({
    data: [
      { connectionId: connection.id, identificationHash: "h-giro", uidSealed: "x", iban: GIRO, name: "Girokonto" },
      { connectionId: connection.id, identificationHash: "h-sav", uidSealed: "x", iban: SAVINGS, ibanLast4: "1278", name: "Tagesgeld" },
    ],
  });
});

async function savingsRole(role: "SAVINGS" | "BUDGET") {
  const account = await prisma.bankAccount.findFirstOrThrow({ where: { iban: SAVINGS } });
  return setAccountRole(prisma, { userId, householdId, accountId: account.id, role, savingsAccountId: null });
}

describe("bank account roles", () => {
  it("counts a transfer between own accounts once, on the budget side", async () => {
    const nov = await prisma.month.create({ data: { householdId, year: 2026, month: 11 } });
    await prisma.entry.create({ data: { monthId: nov.id, section: Section.INCOME, label: "Puffer", amount: 700 } });
    // Money from the savings account to the current account: two legs.
    const out = await tx(SAVINGS, "2026-11-20", -700, GIRO, "Puffer");
    const into = await tx(GIRO, "2026-11-20", 700, SAVINGS, "Puffer");
    // Money from the current account to the savings account.
    const save = await tx(GIRO, "2026-11-02", -150, SAVINGS, "Weihnachten");
    const saveLeg = await tx(SAVINGS, "2026-11-02", 150, GIRO, "Weihnachten");

    expect(await savingsRole("SAVINGS")).toBe(true);
    await categorizeInbox(prisma, householdId);

    expect(await reload(out.id)).toMatchObject({ ignored: true, autoReason: "OWN_ACCOUNT", monthId: null });
    expect(await reload(saveLeg.id)).toMatchObject({ ignored: true, autoReason: "OWN_ACCOUNT" });
    expect(await reload(into.id)).toMatchObject({ section: "INCOME", monthId: nov.id, autoReason: "TRANSFER" });
    expect(await reload(save.id)).toMatchObject({ section: "RUECKLAGE", monthId: nov.id, autoReason: "TRANSFER" });

    // The new savings account under Sparen is linked.
    const linked = await prisma.bankAccount.findFirstOrThrow({ where: { iban: SAVINGS }, include: { savingsAccount: true } });
    expect(linked.savingsAccount?.name).toBe("Tagesgeld");

    // Sparen lists the savings bookings and what the budget made of them.
    const bank = await loadBankSavings(householdId, linked.savingsAccountId!);
    expect(bank?.source).toBe("DKB ·· 1278");
    expect(bank?.movements.map((m) => [m.label, m.amount, m.note])).toEqual([
      ["Aufs Girokonto · Puffer", -700, "Einnahme im Budget"],
      ["Vom Girokonto · Weihnachten", 150, "Rücklage im Budget"],
    ]);
    // The Umsätze month list shows only the budget side.
    const listed = await loadMonthTransactions(householdId, 2026, 11);
    expect(listed.map((t) => [t.amount, t.transfer])).toEqual([
      [700, true],
      [-150, true],
    ]);
  });

  it("puts the savings bookings back when the account is budget again", async () => {
    await prisma.month.create({ data: { householdId, year: 2026, month: 11 } });
    const leg = await tx(SAVINGS, "2026-11-20", 33.1, null, "Zinsen");
    await savingsRole("SAVINGS");
    await categorizeInbox(prisma, householdId);
    expect((await reload(leg.id)).ignored).toBe(true);

    await savingsRole("BUDGET");
    await categorizeInbox(prisma, householdId);
    expect(await reload(leg.id)).toMatchObject({ ignored: false, autoReason: null });
  });

  it("leaves a manual decision on the budget side alone", async () => {
    const nov = await prisma.month.create({ data: { householdId, year: 2026, month: 11 } });
    const fix = await prisma.expenseColumn.create({ data: { monthId: nov.id, name: "Fixkosten", position: 0 } });
    const manual = await tx(GIRO, "2026-11-05", -50, SAVINGS, "Rate");
    await prisma.transaction.update({
      where: { id: manual.id },
      data: { monthId: nov.id, section: Section.EXPENSE, columnId: fix.id },
    });
    await savingsRole("SAVINGS");
    await categorizeInbox(prisma, householdId);
    expect(await reload(manual.id)).toMatchObject({ section: "EXPENSE", columnId: fix.id, autoReason: null });
  });

  it("refuses someone who does not own the connection", async () => {
    const other = await prisma.user.create({ data: { name: "Max", email: "max@example.invalid", passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: other.id, householdId, role: "EDITOR" } });
    const account = await prisma.bankAccount.findFirstOrThrow({ where: { iban: SAVINGS } });
    const ok = await setAccountRole(prisma, {
      userId: other.id,
      householdId,
      accountId: account.id,
      role: "SAVINGS",
      savingsAccountId: null,
    });
    expect(ok).toBe(false);
  });
});
