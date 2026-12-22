// Own merchant names against a real database: one name for every spelling
// of a merchant, reset, search, and who may rename. All data is synthetic.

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

import { confirmMerchantName, confirmMerchantNames, setMerchantName } from "@/lib/merchant-name-actions";
import { countMerchantNames, loadMerchants } from "@/lib/merchant-names";
import { prisma } from "@/lib/prisma";
import { loadMerchantBookings, searchTransactions } from "@/lib/transaction-search";
import { loadMonthTransactions } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let seq = 0;

async function tx(householdId: string, counterparty: string | null, purpose: string | null = null) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date("2026-03-10T00:00:00Z"),
      amount: new Prisma.Decimal(-12),
      counterparty,
      purpose,
      ignored: true,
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
});

const MARCH = { year: 2026, month: 3 };

async function titles() {
  const rows = await loadMonthTransactions(home.id, 2026, 3);
  return rows.map((r) => r.title).sort();
}

describe("own merchant names", () => {
  it("names every spelling of a merchant at once, and resets again", async () => {
    await tx(home.id, "REWE SAGT DANKE 4711");
    await tx(home.id, "REWE Markt GmbH");
    await tx(home.id, "Arbeitgeber GmbH");
    session.userId = anna.id;

    const merchants = await loadMerchants(home.id, MARCH);
    expect(merchants.map((m) => [m.key, m.count, m.own]).sort()).toEqual([
      ["arbeitgeber", 1, false],
      ["rewe", 2, false],
    ]);
    // Every booking is from March: all count for March, none for April.
    expect(merchants.every((m) => m.monthCount === m.count)).toBe(true);
    expect((await loadMerchants(home.id, { year: 2026, month: 4 })).every((m) => m.monthCount === 0)).toBe(true);

    expect(await setMerchantName("rewe", "  Rewe ")).toEqual({ ok: true, name: "Rewe", own: true });
    expect(await titles()).toEqual(["Arbeitgeber GmbH", "Rewe", "Rewe"]);
    expect((await loadMerchants(home.id, MARCH)).find((m) => m.key === "rewe")).toMatchObject({ name: "Rewe", own: true, count: 2 });

    // A later booking of the merchant gets the name too.
    await tx(home.id, "REWE 0815");
    expect((await titles()).filter((t) => t === "Rewe")).toHaveLength(3);

    // Empty = the bank's names again.
    expect(await setMerchantName("rewe", "")).toMatchObject({ ok: true, own: false });
    expect(await prisma.merchantName.count()).toBe(0);
  });

  it("names a PayPal debit without a shop as plain PayPal", async () => {
    await tx(home.id, "PayPal Europe S.a.r.l. et Cie S.C.A", "1040 PP.4711.PP . Abbuchung");
    await tx(home.id, "PayPal Europe S.a.r.l. et Cie S.C.A", "Ihr Einkauf bei Beispiel Shop");
    session.userId = anna.id;
    expect(await setMerchantName("paypal europe", "PayPal")).toMatchObject({ ok: true });
    expect(await titles()).toEqual(["Beispiel Shop", "PayPal"]);
  });

  it("finds a merchant by its own name", async () => {
    await tx(home.id, "DOMINOS PIZZA DEUTSCHL. 1203");
    await tx(home.id, "Pizzeria Beispiel");
    session.userId = anna.id;
    await setMerchantName("dominos pizza", "Domino's");

    const result = await searchTransactions(home.id, { q: "domino's", type: "all", category: null, period: "all", months: null });
    expect(result.groups.flatMap((g) => g.items.map((i) => i.title))).toEqual(["Domino's"]);
  });

  it("lists every booking of exactly one merchant, own household only", async () => {
    await tx(home.id, "REWE SAGT DANKE 4711");
    await tx(home.id, "REWE Markt GmbH");
    await tx(home.id, "REWE Group Kantine"); // another merchant key, same word
    const other = await prisma.household.findFirstOrThrow({ where: { NOT: { id: home.id } } });
    await tx(other.id, "REWE SAGT DANKE 4711");
    session.userId = anna.id;
    await setMerchantName("rewe", "Rewe");

    const result = await loadMerchantBookings(home.id, "rewe");
    expect(result?.total).toBe(2);
    expect(result?.sum).toBe(0); // the synthetic rows are ignored
    expect(result?.groups.flatMap((g) => g.items.map((i) => i.title))).toEqual(["Rewe", "Rewe"]);
    expect(result?.merchant).toMatchObject({ key: "rewe", name: "Rewe", own: true, count: 2 });
    expect(result?.merchant.transactionIds).toHaveLength(2);

    // A single booking is enough for the detail.
    expect((await loadMerchantBookings(home.id, "rewe group"))?.total).toBe(1);
    expect(await loadMerchantBookings(home.id, "aldi")).toBeNull();
  });

  it("lets only editors rename merchants of their own household", async () => {
    await tx(home.id, "REWE SAGT DANKE 4711");

    session.userId = vera.id; // VIEWER
    expect(await setMerchantName("rewe", "Rewe")).toEqual({ ok: false });
    session.userId = mallory.id; // other household, no REWE booking there
    expect(await setMerchantName("rewe", "Rewe")).toEqual({ ok: false });
    session.userId = anna.id;
    expect(await setMerchantName("aldi", "Aldi")).toEqual({ ok: false }); // no such booking
    expect(await setMerchantName("rewe", "x".repeat(41))).toEqual({ ok: false });
    expect(await prisma.merchantName.count()).toBe(0);
  });

  it("checks several merchants at once and keeps own names", async () => {
    await tx(home.id, "REWE SAGT DANKE 4711");
    await tx(home.id, "ALDI SUED 123");
    await tx(home.id, "DM DROGERIE MARKT");
    session.userId = vera.id; // VIEWER
    expect(await confirmMerchantNames(["rewe"])).toBe(0);
    session.userId = anna.id;
    const keys = (await loadMerchants(home.id, MARCH)).map((m) => m.key);
    const dm = (await loadMerchants(home.id, MARCH)).find((m) => m.bankName.startsWith("DM"));
    expect((await setMerchantName(dm!.key, "dm")).ok).toBe(true);

    // Unknown keys and duplicates are skipped, the own name stays.
    expect(await confirmMerchantNames([...keys, keys[0], "lidl"])).toBe(2);
    const after = await loadMerchants(home.id, MARCH);
    expect(after.every((m) => m.checked)).toBe(true);
    expect(after.find((m) => m.own)?.name).toBe("dm");
    expect(await confirmMerchantNames([])).toBe(0);
  });

  it("checks a merchant with \"Passt so\" without renaming it", async () => {
    await tx(home.id, "REWE SAGT DANKE 4711");
    session.userId = vera.id; // VIEWER
    expect(await confirmMerchantName("rewe")).toBe(false);
    session.userId = anna.id;
    expect(await confirmMerchantName("aldi")).toBe(false); // no such booking

    expect(await confirmMerchantName("rewe")).toBe(true);
    expect((await loadMerchants(home.id, MARCH))[0]).toMatchObject({ name: "REWE SAGT DANKE 4711", own: false, checked: true });
    expect(await titles()).toEqual(["REWE SAGT DANKE 4711"]);
    expect(await countMerchantNames(home.id)).toBe(0);

    // An own name later replaces it; removing that sends it back to unchecked.
    await setMerchantName("rewe", "Rewe");
    expect((await loadMerchants(home.id, MARCH))[0]).toMatchObject({ name: "Rewe", own: true, checked: true });
    await setMerchantName("rewe", "");
    expect((await loadMerchants(home.id, MARCH))[0]).toMatchObject({ own: false, checked: false });
  });
});
