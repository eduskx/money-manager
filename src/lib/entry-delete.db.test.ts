// Deleting a plan entry against a real database: its bank booking stays in
// the month and place it had, even a month-end salary that only counted for
// the next month because of that entry. Synthetic data.

import { AutoReason, Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { deleteEntry, deleteTagesgeldEntry } from "@/lib/actions";
import { removeColumnEntries } from "@/lib/category-transactions";
import { undoDelete } from "@/lib/entry-undo-actions";
import { prisma } from "@/lib/prisma";
import { categorizeInbox } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let householdId: string;
let userId: string;
let nov: { id: string };
let dec: { id: string };
let seq = 0;

function booking(date: string, amount: number, counterparty: string, purpose: string) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      account: "DE00100000000000001111",
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      purpose,
    },
  });
}

const form = (id: string) => {
  const data = new FormData();
  data.set("id", id);
  return data;
};

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
  userId = (await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } })).id;
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  await prisma.membership.create({ data: { userId, householdId, role: "OWNER" } });
  nov = await prisma.month.create({ data: { householdId, year: 2026, month: 11 } });
  dec = await prisma.month.create({ data: { householdId, year: 2026, month: 12 } });
  for (const month of [nov, dec]) {
    await prisma.entry.create({ data: { monthId: month.id, section: Section.INCOME, label: "Gehalt", amount: 2300 } });
  }
});

describe("deleting a plan entry", () => {
  it("keeps a month-end salary in the month it counted for", async () => {
    const salary = await booking("2026-11-28", 2300, "Muster Werke GmbH", "Lohn Gehalt 11/2026");
    await categorizeInbox(prisma, householdId);
    const placed = await prisma.transaction.findUniqueOrThrow({ where: { id: salary.id } });
    expect(placed).toMatchObject({ monthId: dec.id, section: Section.INCOME });
    expect(placed.entryId).not.toBeNull();

    session.userId = userId;
    await deleteEntry(form(placed.entryId!));
    // The next sync runs the whole automatic pass again.
    await categorizeInbox(prisma, householdId);

    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: salary.id } });
    expect(after).toMatchObject({ monthId: dec.id, section: Section.INCOME, entryId: null, autoReason: null });
    expect(await prisma.entry.count({ where: { monthId: dec.id } })).toBe(0);
  });

  it("keeps the bookings of a category whose entries are removed", async () => {
    const column = await prisma.expenseColumn.create({ data: { monthId: dec.id, name: "Weihnachten", position: 0 } });
    const gift = await prisma.entry.create({
      data: { monthId: dec.id, section: Section.EXPENSE, columnId: column.id, label: "Geschenk", amount: 40 },
    });
    const paid = await booking("2026-12-10", -40, "Spielwaren Muster", "Geschenk");
    await prisma.transaction.update({
      where: { id: paid.id },
      data: { monthId: dec.id, section: Section.EXPENSE, columnId: column.id, entryId: gift.id, autoReason: AutoReason.PLAN },
    });

    expect(await removeColumnEntries(householdId, column.id)).toBe(1);
    await categorizeInbox(prisma, householdId);

    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: paid.id } })).toMatchObject({
      monthId: dec.id,
      columnId: column.id,
      entryId: null,
      autoReason: null,
    });
  });

  it("leaves the bookings of other households alone", async () => {
    const other = (await prisma.household.create({ data: { name: "Fremd" } })).id;
    const otherMonth = await prisma.month.create({ data: { householdId: other, year: 2026, month: 12 } });
    const entry = await prisma.entry.create({ data: { monthId: otherMonth.id, section: Section.INCOME, label: "Gehalt", amount: 1 } });

    session.userId = userId;
    await deleteEntry(form(entry.id));
    expect(await prisma.entry.findUnique({ where: { id: entry.id } })).not.toBeNull();
  });
});

describe("Rückgängig after deleting", () => {
  const transaction = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });

  beforeEach(() => {
    session.userId = userId;
  });

  it("brings back the entry with everything on it, its bookings and its deposit", async () => {
    const account = await prisma.savingsAccount.create({ data: { householdId, name: "Tagesgeld" } });
    const block = await prisma.tagesgeldBlock.create({ data: { accountId: account.id, kind: "EINNAHMEN", name: "Einnahmen" } });
    const reserve = await prisma.entry.create({
      data: {
        monthId: dec.id, section: Section.RUECKLAGE, label: "Urlaub", amount: 50.5, formula: "=25,25*2", position: 3,
        dueDay: 4, matchKey: "sparen", markedPaid: true, savingsAccountId: account.id,
      },
    });
    const deposit = await prisma.tagesgeldEntry.create({
      data: { blockId: block.id, label: "Urlaub", amount: 50.5, sourceEntryId: reserve.id },
    });

    const deleted = await deleteEntry(form(reserve.id));
    expect(await prisma.entry.findUnique({ where: { id: reserve.id } })).toBeNull();
    expect(await undoDelete(deleted!)).toBe(true);

    expect(await prisma.entry.findUniqueOrThrow({ where: { id: reserve.id } })).toEqual(reserve);
    expect(await prisma.tagesgeldEntry.findUniqueOrThrow({ where: { id: deposit.id } })).toEqual(deposit);
  });

  it("links the booking again and lets the app decide about it as before", async () => {
    const salary = await booking("2026-11-28", 2300, "Muster Werke GmbH", "Lohn Gehalt 11/2026");
    await categorizeInbox(prisma, householdId);
    const before = await transaction(salary.id);

    const deleted = await deleteEntry(form(before.entryId!));
    expect(await transaction(salary.id)).toMatchObject({ entryId: null, autoReason: null });
    await undoDelete(deleted!);

    const { entryId, autoReason, ruleId, entryManual, monthId } = before;
    expect(await transaction(salary.id)).toMatchObject({ entryId, autoReason, ruleId, entryManual, monthId });
  });

  it("leaves a booking alone that was moved in the meantime", async () => {
    const salary = await booking("2026-11-28", 2300, "Muster Werke GmbH", "Lohn Gehalt 11/2026");
    await categorizeInbox(prisma, householdId);
    const deleted = await deleteEntry(form((await transaction(salary.id)).entryId!));
    await prisma.transaction.update({ where: { id: salary.id }, data: { monthId: nov.id } });
    await undoDelete(deleted!);
    expect(await transaction(salary.id)).toMatchObject({ monthId: nov.id, autoReason: null });
  });

  it("restores once when sent twice, and says no when the month is gone", async () => {
    const entry = await prisma.entry.findFirstOrThrow({ where: { monthId: dec.id } });
    const deleted = await deleteEntry(form(entry.id));
    expect(await undoDelete(deleted!)).toBe(true);
    expect(await undoDelete(deleted!)).toBe(true);
    expect(await prisma.entry.count({ where: { monthId: dec.id } })).toBe(1);

    const again = await deleteEntry(form(entry.id));
    await prisma.month.delete({ where: { id: dec.id } });
    expect(await undoDelete(again!)).toBe(false);
  });

  it("brings back a savings movement", async () => {
    const account = await prisma.savingsAccount.create({ data: { householdId, name: "Tagesgeld" } });
    const block = await prisma.tagesgeldBlock.create({ data: { accountId: account.id, kind: "AUSGABEN", name: "Ausgaben" } });
    const movement = await prisma.tagesgeldEntry.create({
      data: { blockId: block.id, label: "Reifen", amount: 435, date: new Date("2026-12-10"), year: 2026 },
    });
    const deleted = await deleteTagesgeldEntry(form(movement.id));
    expect(await prisma.tagesgeldEntry.count()).toBe(0);
    expect(await undoDelete(deleted!)).toBe(true);
    expect(await prisma.tagesgeldEntry.findUniqueOrThrow({ where: { id: movement.id } })).toEqual(movement);
  });

  it("reaches nothing in another household", async () => {
    const other = await prisma.household.create({ data: { name: "Fremd" } });
    const otherMonth = await prisma.month.create({ data: { householdId: other.id, year: 2026, month: 12 } });
    const foreign = await prisma.savingsAccount.create({ data: { householdId: other.id, name: "Fremd" } });
    const entry = await prisma.entry.findFirstOrThrow({ where: { monthId: dec.id } });
    const deleted = (await deleteEntry(form(entry.id)))!;

    expect(await undoDelete({ ...deleted, entry: { ...deleted.entry, monthId: otherMonth.id } })).toBe(false);
    await undoDelete({ ...deleted, entry: { ...deleted.entry, savingsAccountId: foreign.id } });
    expect(await prisma.entry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ savingsAccountId: null });
  });
});
