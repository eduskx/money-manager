// The bookings of a category in its month (L3) against a real database:
// what the list shows, own titles, removing typed entries, and who may.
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
  clearColumnEntries,
  loadColumnTransactions,
  renameTransaction,
} from "@/lib/category-transaction-actions";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let seq = 0;

const user = (name: string) =>
  prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

async function household(members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: { name: "Wir", memberships: { create: members.map(([userId, role]) => ({ userId, role })) } },
  });
}

async function booking(
  householdId: string,
  monthId: string,
  columnId: string,
  amount: number,
  day: number,
  extra: Partial<Prisma.TransactionUncheckedCreateInput> = {},
) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(Date.UTC(2026, 11, day)),
      amount: new Prisma.Decimal(amount),
      counterparty: "REWE Markt GmbH",
      purpose: "REWE SAGT DANKE 0000",
      monthId,
      section: "EXPENSE",
      columnId,
      ...extra,
    },
  });
}

let anna: { id: string };
let vera: { id: string };
let home: { id: string };
let monthId: string;
let food: string;
let fix: string;

beforeEach(async () => {
  await resetDatabase();
  anna = await user("anna");
  vera = await user("vera");
  home = await household([
    [anna.id, "OWNER"],
    [vera.id, "VIEWER"],
  ]);
  await prisma.user.updateMany({ where: { id: { in: [anna.id, vera.id] } }, data: { activeHouseholdId: home.id } });
  const month = await prisma.month.create({
    data: {
      householdId: home.id,
      year: 2026,
      month: 12,
      columns: { create: [{ name: "Lebensmittel", position: 0, budgetLimit: 400 }, { name: "Fixkosten", position: 1 }] },
    },
    include: { columns: { orderBy: { position: "asc" } } },
  });
  monthId = month.id;
  [food, fix] = month.columns.map((c) => c.id);
  session.userId = anna.id;
});

describe("category bookings", () => {
  it("lists the category's counting bookings, newest first", async () => {
    await booking(home.id, monthId, food, -24.17, 15);
    await booking(home.id, monthId, food, -104.26, 7);
    await booking(home.id, monthId, food, 5, 9, { counterparty: "REWE Markt GmbH" }); // refund
    await booking(home.id, monthId, food, -50, 10, { ignored: true }); // split original
    await booking(home.id, monthId, fix, -30, 3);
    await prisma.categoryRule.create({
      data: { householdId: home.id, key: "rewe", label: "REWE Markt GmbH", section: "EXPENSE", columnName: "Lebensmittel" },
    });

    const rows = await loadColumnTransactions(food);
    expect(rows?.map((r) => [r.date, r.amount])).toEqual([
      ["2026-12-15", 24.17],
      ["2026-12-09", -5],
      ["2026-12-07", 104.26],
    ]);
    expect(rows?.[0].merchant).toBe("REWE Markt GmbH");
    expect(rows?.[0]).toMatchObject({ key: "rewe", ruleHere: true });
  });

  it("keeps an own title per booking, empty clears it", async () => {
    const t = await booking(home.id, monthId, food, -104.26, 7);
    expect(await renameTransaction(t.id, "  Wocheneinkauf 1 ")).toBe(true);
    expect((await loadColumnTransactions(food))?.[0].customTitle).toBe("Wocheneinkauf 1");
    expect(await renameTransaction(t.id, "")).toBe(true);
    expect((await loadColumnTransactions(food))?.[0].customTitle).toBeNull();
  });

  it("removes only the typed entries of that category", async () => {
    await prisma.entry.createMany({
      data: [
        { monthId, section: "EXPENSE", columnId: food, label: "Rewe", amount: 100 },
        { monthId, section: "EXPENSE", columnId: food, label: "dm", amount: 25 },
        { monthId, section: "EXPENSE", columnId: fix, label: "Miete", amount: 800 },
      ],
    });
    const t = await booking(home.id, monthId, food, -24.17, 15);

    expect(await clearColumnEntries(food)).toBe(2);
    expect(await prisma.entry.count({ where: { monthId } })).toBe(1);
    expect(await prisma.transaction.count({ where: { id: t.id } })).toBe(1);
  });

  it("lets a viewer read but not change, and strangers see nothing", async () => {
    const t = await booking(home.id, monthId, food, -24.17, 15);
    await prisma.entry.create({ data: { monthId, section: "EXPENSE", columnId: food, label: "Rewe", amount: 100 } });

    session.userId = vera.id;
    expect(await loadColumnTransactions(food)).toHaveLength(1);
    expect(await renameTransaction(t.id, "Meins")).toBe(false);
    expect(await clearColumnEntries(food)).toBe(0);

    const mallory = await user("mallory");
    session.userId = mallory.id;
    expect(await loadColumnTransactions(food)).toBeNull();
    expect(await renameTransaction(t.id, "Meins")).toBe(false);
    expect(await clearColumnEntries(food)).toBe(0);
    expect(await prisma.entry.count({ where: { monthId } })).toBe(1);
  });
});
