// Split, search and subscriptions against a real database: a split counts
// its parts once, undo restores the original, search finds a split by any
// part's category, and the subscription list reads only real charges.

import { Prisma, TransactionSource } from "@prisma/client";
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

import { prisma } from "@/lib/prisma";
import { splitTransaction, unsplitTransaction } from "@/lib/transaction-actions";
import { loadSubscriptions, searchTransactions } from "@/lib/transaction-search";
import { assignTransaction, countInbox, loadMonthActuals, loadMonthTransactions } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

async function setup(role: "OWNER" | "VIEWER" = "OWNER") {
  const user = await prisma.user.create({ data: { name: "a", email: "a@example.invalid", passwordHash: "x" } });
  const household = await prisma.household.create({
    data: { name: "H", memberships: { create: [{ userId: user.id, role }] } },
  });
  await prisma.user.update({ where: { id: user.id }, data: { activeHouseholdId: household.id } });
  const month = await prisma.month.create({ data: { householdId: household.id, year: 2026, month: 12 } });
  const food = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Lebensmittel", position: 0 } });
  const home = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Haushalt", position: 1 } });
  session.userId = user.id;
  return { user, household, month, food, home };
}

let seq = 0;
function tx(householdId: string, date: string, amount: string, counterparty: string, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: TransactionSource.DKB_GIRO,
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      ...extra,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
});

describe("split", () => {
  it("counts the parts once and lists the original with them", async () => {
    const { household, month, food, home } = await setup();
    const t = await tx(household.id, "2026-12-09", "-64.80", "dm-drogerie markt");

    const res = await splitTransaction({
      transactionId: t.id,
      month: { year: 2026, month: 12 },
      parts: [
        { target: { kind: "column", columnId: food.id }, cents: 4000 },
        { target: { kind: "column", columnId: home.id }, cents: 2480 },
      ],
    });
    expect(res).toEqual({ ok: true });

    const actuals = await loadMonthActuals(month.id);
    expect(actuals.expenses).toBeCloseTo(64.8);
    expect(actuals.byColumn[food.id]).toBeCloseTo(40);
    expect(actuals.byColumn[home.id]).toBeCloseTo(24.8);
    expect(await countInbox(household.id)).toBe(0);

    const list = await loadMonthTransactions(household.id, 2026, 12);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: t.id, assignedTo: "Aufgeteilt: Lebensmittel, Haushalt", ignored: false });

    // A split original is not assignable on its own.
    expect(await assignTransaction({ householdId: household.id, transactionId: t.id, choice: { kind: "ignore" }, learn: false })).toMatchObject({ ok: false });
  });

  it("re-splitting replaces the parts, undo returns the original to the inbox", async () => {
    const { household, month, food, home } = await setup();
    // A merchant nothing knows, so undo leaves it in the inbox.
    const t = await tx(household.id, "2026-12-09", "-50.00", "Laden Beispiel");
    const split = (a: number, b: number) =>
      splitTransaction({
        transactionId: t.id,
        month: { year: 2026, month: 12 },
        parts: [
          { target: { kind: "column", columnId: food.id }, cents: a },
          { target: { kind: "column", columnId: home.id }, cents: b },
        ],
      });
    await split(1000, 4000);
    await split(3000, 2000);
    expect(await prisma.transaction.count({ where: { splitFromId: t.id } })).toBe(2);
    expect((await loadMonthActuals(month.id)).byColumn[food.id]).toBeCloseTo(30);

    await unsplitTransaction(t.id);
    expect(await prisma.transaction.count({ where: { splitFromId: t.id } })).toBe(0);
    expect(await countInbox(household.id)).toBe(1);
    expect((await loadMonthActuals(month.id)).expenses).toBe(0);
  });

  it("refuses parts that do not add up, and viewers", async () => {
    const { household, food, home } = await setup();
    const t = await tx(household.id, "2026-12-09", "-50.00", "dm");
    const parts = [
      { target: { kind: "column" as const, columnId: food.id }, cents: 1000 },
      { target: { kind: "column" as const, columnId: home.id }, cents: 3000 },
    ];
    expect(await splitTransaction({ transactionId: t.id, month: { year: 2026, month: 12 }, parts })).toEqual({ ok: false, reason: "sum" });

    const other = await setup2(household.id);
    session.userId = other;
    parts[1].cents = 4000;
    expect(await splitTransaction({ transactionId: t.id, month: { year: 2026, month: 12 }, parts })).toMatchObject({ ok: false });
    expect(await prisma.transaction.count({ where: { splitFromId: t.id } })).toBe(0);
  });
});

async function setup2(householdId: string) {
  const viewer = await prisma.user.create({ data: { name: "v", email: "v@example.invalid", passwordHash: "x" } });
  await prisma.membership.create({ data: { userId: viewer.id, householdId, role: "VIEWER" } });
  await prisma.user.update({ where: { id: viewer.id }, data: { activeHouseholdId: householdId } });
  return viewer.id;
}

describe("search", () => {
  it("finds by text, amount and a split part's category", async () => {
    const { household, food, home } = await setup();
    await tx(household.id, "2026-12-11", "-23.75", "REWE Markt");
    await tx(household.id, "2026-11-20", "-13.99", "Netflix");
    const dm = await tx(household.id, "2026-12-09", "-64.80", "dm-drogerie markt");
    await splitTransaction({
      transactionId: dm.id,
      month: { year: 2026, month: 12 },
      parts: [
        { target: { kind: "column", columnId: food.id }, cents: 4000 },
        { target: { kind: "column", columnId: home.id }, cents: 2480 },
      ],
    });
    const base = { type: "all", category: null, period: "all", months: null } as const;

    const rewe = await searchTransactions(household.id, { ...base, q: "rewe" });
    expect(rewe.total).toBe(1);
    expect(await searchTransactions(household.id, { ...base, q: "13,99" })).toMatchObject({ total: 1, sum: -13.99 });

    const byCategory = await searchTransactions(household.id, { ...base, q: "", category: "haushalt" });
    expect(byCategory.groups.flatMap((g) => g.items.map((i) => i.id))).toEqual([dm.id]);
    // The parts themselves are never listed.
    expect((await searchTransactions(household.id, { ...base, q: "dm" })).total).toBe(1);
  });
});

describe("subscriptions", () => {
  it("finds a monthly charge, ignoring transfers", async () => {
    const { household } = await setup();
    const today = new Date();
    const back = (months: number) => {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months, 3));
      return d.toISOString().slice(0, 10);
    };
    for (const m of [0, 1, 2]) await tx(household.id, back(m), "-13.99", "Netflix International B.V.");
    for (const m of [0, 1, 2]) await tx(household.id, back(m), "-500.00", "Eigenes Konto", { ignored: true });
    const subs = await loadSubscriptions(household.id, today);
    expect(subs.map((s) => [s.name, s.cents])).toEqual([["Netflix International B.V.", 1399]]);
  });
});
