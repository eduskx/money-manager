// "Kategorie" on the search's merchant card against a real database: the
// rule, re-sorting the found bookings, what stays put, who may do it, and
// the card itself in the search. All data is synthetic.

import { Prisma, type AutoReason, type HouseholdRole } from "@prisma/client";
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

import { loadCategoryLinkInfo } from "@/lib/category-links";
import { setMerchantCategoryAction } from "@/lib/merchant-category-actions";
import { prisma } from "@/lib/prisma";
import { countTransactions, searchTransactions } from "@/lib/transaction-search";
import { resetDatabase } from "@/test/db";

let seq = 0;

type Place = { monthId?: string | null; columnId?: string | null; ruleId?: string | null; autoReason?: AutoReason | null };

async function tx(householdId: string, counterparty: string, amount: number, place: Place = {}) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date("2026-03-10T00:00:00Z"),
      amount: new Prisma.Decimal(amount),
      counterparty,
      monthId: place.monthId ?? null,
      section: place.columnId ? "EXPENSE" : null,
      columnId: place.columnId ?? null,
      ruleId: place.ruleId ?? null,
      autoReason: place.autoReason ?? null,
    },
  });
}

async function household(members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: { name: "Wir", memberships: { create: members.map(([userId, role]) => ({ userId, role })) } },
  });
}

const user = (name: string) => prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

let anna: { id: string };
let vera: { id: string };
let mallory: { id: string };
let home: { id: string };
let march: { id: string };
let essen: { id: string };
let luxus: { id: string };

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
  anna = await user("anna");
  vera = await user("vera");
  mallory = await user("mallory");
  home = await household([
    [anna.id, "OWNER"],
    [vera.id, "VIEWER"],
  ]);
  await household([[mallory.id, "OWNER"]]);
  march = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 3 } });
  essen = await prisma.expenseColumn.create({ data: { monthId: march.id, name: "Essen", position: 0, emoji: "🛒" } });
  luxus = await prisma.expenseColumn.create({ data: { monthId: march.id, name: "Luxus", position: 1 } });
});

async function placeOf(id: string) {
  return prisma.transaction.findUniqueOrThrow({ where: { id }, select: { columnId: true, ruleId: true, autoReason: true } });
}

describe("merchant card in the search", () => {
  it("shows one merchant with count, average and its usual category", async () => {
    await tx(home.id, "REWE Markt GmbH", -20, { monthId: march.id, columnId: luxus.id });
    await tx(home.id, "REWE SAGT DANKE 4711", -10, { monthId: march.id, columnId: luxus.id });
    await tx(home.id, "EDEKA Beispiel", -5);
    const rewe = await searchTransactions(home.id, { q: "rewe", type: "all", category: null, months: null });
    expect(rewe.merchant).toMatchObject({ key: "rewe", ruleKey: "rewe", count: 2, averageOut: 15, mostlyIn: "Luxus" });
    const all = await searchTransactions(home.id, { q: "e", type: "all", category: null, months: null });
    expect(all.merchant).toBeNull();
  });

  it("filters by the month a booking counts for, not its day", async () => {
    // All booked on 10 March; the April one was moved there by hand.
    const april = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 4 } });
    const food = await prisma.expenseColumn.create({ data: { monthId: april.id, name: "Essen", position: 0 } });
    const placed = await tx(home.id, "REWE Markt GmbH", -20, { monthId: march.id, columnId: essen.id });
    const moved = await tx(home.id, "REWE Markt GmbH", -30, { monthId: april.id, columnId: food.id });
    const open = await tx(home.id, "EDEKA Beispiel", -5);
    const ids = async (from: number, to: number) => {
      const months = { from: { year: 2026, month: from }, to: { year: 2026, month: to } };
      const r = await searchTransactions(home.id, { q: "", type: "all", category: null, months });
      return r.groups.flatMap((g) => g.items.map((i) => i.id)).sort();
    };
    expect(await ids(3, 3)).toEqual([placed.id, open.id].sort());
    expect(await ids(4, 4)).toEqual([moved.id]);
    expect(await ids(3, 4)).toEqual([placed.id, moved.id, open.id].sort());
    expect(await ids(1, 2)).toEqual([]);
  });

  it("leaves own savings accounts out until a text asks for them", async () => {
    const own = await tx(home.id, "Tagesgeld Beispiel", 50);
    await prisma.transaction.update({ where: { id: own.id }, data: { ignored: true, autoReason: "OWN_ACCOUNT" } });
    const none = { type: "all", category: null, months: null } as const;
    expect((await searchTransactions(home.id, { ...none, q: "" })).total).toBe(0);
    expect(await countTransactions(home.id, none)).toBe(0);
    expect((await searchTransactions(home.id, { ...none, q: "tagesgeld" })).total).toBe(1);
  });

  it("sums every match, a split booking only through the parts of the category", async () => {
    await tx(home.id, "REWE Markt GmbH", -20, { monthId: march.id, columnId: essen.id });
    const split = await tx(home.id, "dm Drogerie", -30);
    await prisma.transaction.update({ where: { id: split.id }, data: { ignored: true } });
    for (const [amount, columnId] of [[-12, essen.id], [-18, luxus.id]] as const) {
      const part = await tx(home.id, "dm Drogerie", amount, { monthId: march.id, columnId });
      await prisma.transaction.update({ where: { id: part.id }, data: { source: "SPLIT", splitFromId: split.id } });
    }
    const essenOnly = await searchTransactions(home.id, { q: "", type: "all", category: "essen", months: null });
    expect(essenOnly).toMatchObject({ total: 2, sum: -32, merchant: null });
    expect(essenOnly.groups).toMatchObject([{ year: 2026, month: 3, sum: -32 }]);
    expect((await searchTransactions(home.id, { q: "", type: "all", category: null, months: null })).sum).toBe(-50);
    // The sheet's link says how many the list then shows, own household only.
    const now = new Date("2026-03-20T12:00:00Z");
    expect(await loadCategoryLinkInfo(home.id, essen.id, now)).toMatchObject({ count: 2 });
    const other = await prisma.membership.findFirstOrThrow({ where: { userId: mallory.id } });
    expect(await loadCategoryLinkInfo(other.householdId, essen.id, now)).toBeNull();
  });
});

describe("setMerchantCategoryAction", () => {
  it("learns the rule and moves the found bookings, but never one sorted by hand", async () => {
    const guess = await tx(home.id, "REWE Markt GmbH", -20, { monthId: march.id, columnId: luxus.id, autoReason: "MERCHANT_LIST" });
    const open = await tx(home.id, "REWE Markt GmbH", -10);
    const manual = await tx(home.id, "REWE Markt GmbH", -30, { monthId: march.id, columnId: luxus.id });
    const other = await tx(home.id, "EDEKA Beispiel", -5);
    session.userId = anna.id;

    const result = await setMerchantCategoryAction({
      key: "rewe",
      category: "essen",
      transactionIds: [guess.id, open.id, manual.id, other.id],
      resort: true,
    });

    expect(result).toEqual({ ok: true, category: "Essen", moved: 2 });
    const rule = await prisma.categoryRule.findUniqueOrThrow({ where: { householdId_key: { householdId: home.id, key: "rewe" } } });
    expect(rule).toMatchObject({ section: "EXPENSE", columnName: "Essen", ignore: false });
    expect(await placeOf(guess.id)).toEqual({ columnId: essen.id, ruleId: rule.id, autoReason: null });
    expect(await placeOf(open.id)).toEqual({ columnId: essen.id, ruleId: rule.id, autoReason: null });
    expect(await placeOf(manual.id)).toEqual({ columnId: luxus.id, ruleId: null, autoReason: null });
    expect((await placeOf(other.id)).columnId).toBeNull();
  });

  it("without re-sorting only the inbox follows the new rule", async () => {
    const guess = await tx(home.id, "REWE Markt GmbH", -20, { monthId: march.id, columnId: luxus.id, autoReason: "MERCHANT_LIST" });
    const open = await tx(home.id, "REWE Markt GmbH", -10);
    session.userId = anna.id;

    const result = await setMerchantCategoryAction({
      key: "rewe",
      category: "Essen",
      transactionIds: [guess.id, open.id],
      resort: false,
    });

    expect(result).toMatchObject({ ok: true, moved: 0 });
    expect((await placeOf(guess.id)).columnId).toBe(luxus.id);
    expect((await placeOf(open.id)).columnId).toBe(essen.id);
  });

  it("refuses viewers, strangers, unknown categories and other merchants", async () => {
    const open = await tx(home.id, "REWE Markt GmbH", -10);
    const input = { key: "rewe", category: "Essen", transactionIds: [open.id], resort: true };

    session.userId = vera.id;
    expect(await setMerchantCategoryAction(input)).toEqual({ ok: false });
    session.userId = mallory.id;
    expect(await setMerchantCategoryAction(input)).toEqual({ ok: false });
    session.userId = anna.id;
    expect(await setMerchantCategoryAction({ ...input, category: "Urlaub" })).toEqual({ ok: false });
    expect(await setMerchantCategoryAction({ ...input, key: "edeka" })).toEqual({ ok: false });

    expect(await prisma.categoryRule.count()).toBe(0);
    expect((await placeOf(open.id)).columnId).toBeNull();
  });
});
