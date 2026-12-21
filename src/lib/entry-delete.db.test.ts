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

import { deleteEntry } from "@/lib/actions";
import { removeColumnEntries } from "@/lib/category-transactions";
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
