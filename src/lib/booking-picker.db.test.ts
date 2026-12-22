// "Umsatz zuweisen" / "herausnehmen" against a real database (Granola
// 2026-12-20): what the picker offers, bulk assigning, taking out, roles.
// All data is synthetic.

import { Prisma, type HouseholdRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import {
  assignBookingsTo,
  loadAssignableBookings,
  loadTargetTransactions,
  takeOutTransaction,
} from "@/lib/category-transaction-actions";
import { prisma } from "@/lib/prisma";
import { merchantKey } from "@/lib/transaction-rules";
import { categorizeInbox } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let seq = 0;

const user = (name: string) =>
  prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

function booking(day: number, amount: number, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) {
  return prisma.transaction.create({
    data: {
      householdId: home.id,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(Date.UTC(2026, 10, day)),
      amount: new Prisma.Decimal(amount),
      counterparty: "Netflix International B.V.",
      purpose: "NETFLIX.COM",
      ...extra,
    },
  });
}

let anna: { id: string };
let vera: { id: string };
let home: { id: string };
let nov: string;
let food: string;
let fix: string;

beforeEach(async () => {
  await resetDatabase();
  anna = await user("anna");
  vera = await user("vera");
  home = await prisma.household.create({
    data: {
      name: "Wir",
      memberships: {
        create: ([[anna.id, "OWNER"], [vera.id, "VIEWER"]] as [string, HouseholdRole][]).map(([userId, role]) => ({
          userId,
          role,
        })),
      },
    },
  });
  await prisma.user.updateMany({ where: { id: { in: [anna.id, vera.id] } }, data: { activeHouseholdId: home.id } });
  const month = await prisma.month.create({
    data: {
      householdId: home.id,
      year: 2026,
      month: 11,
      columns: { create: [{ name: "Lebensmittel", position: 0 }, { name: "Fixkosten", position: 1, fixed: true }] },
    },
    include: { columns: { orderBy: { position: "asc" } } },
  });
  nov = month.id;
  [food, fix] = month.columns.map((c) => c.id);
  session.userId = anna.id;
});

describe("picker", () => {
  it("offers open, elsewhere placed and ignored bookings of the month, not those already here", async () => {
    const open = await booking(15, -13.99);
    const elsewhere = await booking(3, -43.18, { monthId: nov, section: "EXPENSE", columnId: food, counterparty: "REWE" });
    const here = await booking(1, -850, { monthId: nov, section: "EXPENSE", columnId: fix, counterparty: "Vonovia" });
    const ignored = await booking(9, -5, { ignored: true, counterparty: "Kiosk" });
    await booking(9, -5, { ignored: true, autoReason: "OWN_ACCOUNT" }); // savings account
    await booking(20, -1, { bookingDate: new Date(Date.UTC(2027, 0, 2)) }); // two months later

    const rows = await loadAssignableBookings(nov, { kind: "column", columnId: fix });
    const byId = new Map(rows!.map((r) => [r.id, r]));
    expect(byId.get(open.id)?.group).toBe("inbox");
    expect(byId.get(elsewhere.id)).toMatchObject({ group: "assigned", place: "Lebensmittel" });
    expect(byId.get(ignored.id)?.group).toBe("ignored");
    expect(byId.has(here.id)).toBe(false);
    expect(rows).toHaveLength(3);
  });

  it("offers the neighbouring months and pulls a salary from there", async () => {
    const dec = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 12 } });
    const salary = await booking(30, 2400, { monthId: nov, section: "INCOME", counterparty: "Arbeitgeber GmbH" });
    const open = await booking(12, -9.5, { counterparty: "Kiosk" });
    const after = await booking(1, -20, { bookingDate: new Date(Date.UTC(2027, 0, 5)), counterparty: "Kiosk" });

    const income = { kind: "section", section: "INCOME" } as const;
    const byId = new Map((await loadAssignableBookings(dec.id, income))!.map((r) => [r.id, r]));
    // Same section, but another month: it can move.
    expect(byId.get(salary.id)).toMatchObject({ group: "assigned", place: "Einnahme", monthOffset: -1 });
    expect(byId.get(open.id)).toMatchObject({ group: "inbox", monthOffset: -1 });
    expect(byId.get(after.id)).toMatchObject({ group: "inbox", monthOffset: 1 });

    expect(await assignBookingsTo(dec.id, [salary.id], income)).toBe(1);
    expect(await loadTargetTransactions(nov, income)).toHaveLength(0);
    expect(await loadTargetTransactions(dec.id, income)).toHaveLength(1);
    // A sync later must not send it back to November.
    await categorizeInbox(prisma, home.id);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: salary.id } })).monthId).toBe(dec.id);
  });

  it("refuses a month of another household", async () => {
    const other = await prisma.household.create({ data: { name: "Fremd" } });
    const m = await prisma.month.create({ data: { householdId: other.id, year: 2026, month: 11 } });
    expect(await loadAssignableBookings(m.id, { kind: "section", section: "INCOME" })).toBeNull();
  });
});

describe("assign and take out", () => {
  it("puts bookings into the category by hand and lists them there", async () => {
    const a = await booking(15, -13.99);
    const b = await booking(3, -43.18, { monthId: nov, section: "EXPENSE", columnId: food, ruleId: null, autoReason: "MERCHANT_LIST" });
    expect(await assignBookingsTo(nov, [a.id, b.id], { kind: "column", columnId: fix })).toBe(2);
    const rows = await prisma.transaction.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(rows.every((r) => r.columnId === fix && r.monthId === nov && r.autoReason === null)).toBe(true);
    expect(await prisma.categoryRule.count()).toBe(0); // no rule learned
    expect(await loadTargetTransactions(nov, { kind: "column", columnId: fix })).toHaveLength(2);
  });

  it("lists income with money in positive", async () => {
    await booking(28, 2365.77, { monthId: nov, section: "INCOME", counterparty: "Arbeitgeber GmbH" });
    const rows = await loadTargetTransactions(nov, { kind: "section", section: "INCOME" });
    expect(rows?.[0].amount).toBe(2365.77);
  });

  it("refuses a column of another month", async () => {
    const dec = await prisma.month.create({
      data: { householdId: home.id, year: 2026, month: 12, columns: { create: [{ name: "Fixkosten", position: 0 }] } },
      include: { columns: true },
    });
    const a = await booking(15, -13.99);
    expect(await assignBookingsTo(nov, [a.id], { kind: "column", columnId: dec.columns[0].id })).toBe(0);
  });

  it("takes a booking out to the inbox, and forgets the rule that sends it here when asked", async () => {
    const rule = await prisma.categoryRule.create({
      data: { householdId: home.id, key: merchantKey("Netflix International B.V.", "NETFLIX.COM")!, label: "Netflix", section: "EXPENSE", columnName: "Fixkosten" },
    });
    const a = await booking(15, -13.99, { monthId: nov, section: "EXPENSE", columnId: fix, ruleId: rule.id });
    expect(await takeOutTransaction(a.id, false)).toBe(true);
    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: a.id } });
    expect([after.monthId, after.section, after.columnId, after.ruleId]).toEqual([null, null, null, null]);
    expect(await prisma.categoryRule.count()).toBe(1);

    await prisma.transaction.update({ where: { id: a.id }, data: { monthId: nov, section: "EXPENSE", columnId: fix } });
    expect(await takeOutTransaction(a.id, true)).toBe(true);
    expect(await prisma.categoryRule.count()).toBe(0);
  });

  it("lets a viewer read but not change", async () => {
    const a = await booking(15, -13.99);
    session.userId = vera.id;
    expect(await loadAssignableBookings(nov, { kind: "column", columnId: fix })).toHaveLength(1);
    expect(await assignBookingsTo(nov, [a.id], { kind: "column", columnId: fix })).toBe(0);
    expect(await takeOutTransaction(a.id, false)).toBe(false);
  });
});
