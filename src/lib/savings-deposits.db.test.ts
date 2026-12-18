// Plan reserves that point to a savings account become deposits on it:
// by a tap ("Eingezahlt") or by themselves once a bank booking is linked.
// All data is synthetic.

import { Prisma, Section, TagesgeldKind } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { linkEntries } from "@/lib/entry-links";
import { prisma } from "@/lib/prisma";
import { bookReserve, loadMovements, loadPendingReserves } from "@/lib/savings-deposits";
import { resetDatabase } from "@/test/db";

let householdId: string;
let accountId: string;
let seq = 0;

async function reserve(year: number, month: number, label = "Notgroschen", amount = 200) {
  const m = await prisma.month.upsert({
    where: { householdId_year_month: { householdId, year, month } },
    update: {},
    create: { householdId, year, month },
  });
  return prisma.entry.create({
    data: { monthId: m.id, section: Section.RUECKLAGE, label, amount, savingsAccountId: accountId },
  });
}

async function bankTransfer(entry: { id: string; monthId: string }, date: string, amount: number) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty: "Eigenes Tagesgeld",
      // Names the reserve, so linkEntries (which links afresh) keeps the link.
      purpose: "Notgroschen",
      monthId: entry.monthId,
      section: Section.RUECKLAGE,
      entryId: entry.id,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  accountId = (await prisma.savingsAccount.create({ data: { householdId, name: "Tagesgeld" } })).id;
});

describe("reserve -> deposit by a tap", () => {
  it("books once, on the last day of a past month, and stops asking", async () => {
    const nov = await reserve(2026, 11);
    const now = new Date("2026-12-17T10:00:00Z");
    expect((await loadPendingReserves(accountId, now)).map((r) => r.entryId)).toEqual([nov.id]);

    expect(await bookReserve(prisma, householdId, nov.id, now)).toBe(true);
    expect(await bookReserve(prisma, householdId, nov.id, now)).toBe(false);

    const [m] = await loadMovements(accountId);
    expect(m).toMatchObject({ label: "Notgroschen", amount: 200, date: "2026-11-30", year: 2026, fromBudget: true });
    expect(await loadPendingReserves(accountId, now)).toEqual([]);
  });

  it("refuses a reserve of another household", async () => {
    const nov = await reserve(2026, 11);
    const other = (await prisma.household.create({ data: { name: "Fremd" } })).id;
    expect(await bookReserve(prisma, other, nov.id)).toBe(false);
  });
});

describe("reserve -> deposit from the bank", () => {
  it("follows the linked bookings and goes when the link goes", async () => {
    const dec = await reserve(2026, 12);
    const t = await bankTransfer(dec, "2026-12-02", -180);
    await linkEntries(prisma, householdId);
    expect(await loadMovements(accountId)).toMatchObject([{ amount: 180, date: "2026-12-02", fromBank: true }]);

    await bankTransfer(dec, "2026-12-05", -20);
    await linkEntries(prisma, householdId);
    expect(await loadMovements(accountId)).toMatchObject([{ amount: 200, date: "2026-12-05" }]);

    await prisma.transaction.updateMany({ where: { entryId: dec.id }, data: { entryId: null, monthId: null } });
    await linkEntries(prisma, householdId);
    expect(await loadMovements(accountId)).toEqual([]);
    expect(t.id).toBeTruthy();
  });

  it("never overwrites a deposit a person confirmed", async () => {
    const dec = await reserve(2026, 12);
    await bookReserve(prisma, householdId, dec.id, new Date("2026-12-10T10:00:00Z"));
    await bankTransfer(dec, "2026-12-02", -50);
    await linkEntries(prisma, householdId);
    expect(await loadMovements(accountId)).toMatchObject([{ amount: 200, fromBank: false }]);
  });

  it("keeps the deposit when the plan month is deleted", async () => {
    const dec = await reserve(2026, 12);
    await bookReserve(prisma, householdId, dec.id);
    await prisma.month.delete({ where: { id: dec.monthId } });
    const block = await prisma.tagesgeldBlock.findFirstOrThrow({ where: { accountId, kind: TagesgeldKind.EINNAHMEN } });
    expect(await prisma.tagesgeldEntry.count({ where: { blockId: block.id } })).toBe(1);
  });
});
