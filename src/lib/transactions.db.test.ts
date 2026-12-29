// Transactions against a real database: dedup on re-import, learned rules,
// the inbox, actual amounts, and who may write.
//
// Fixtures are the synthetic exports in src/lib/import/__fixtures__ (March
// 2026). Never put a real bank export here.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

import { accountFingerprint } from "@/lib/iban-fingerprint";
import { prisma } from "@/lib/prisma";
import {
  assignTransaction as assignAction,
  importTransactions,
  unassignTransaction as unassignAction,
} from "@/lib/transaction-actions";
import {
  applyRules,
  assignTransaction,
  countInbox,
  importStatement,
  INBOX_WHERE,
  loadMonthActuals,
} from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./import/__fixtures__/${name}`, import.meta.url)));

const GIRO = fixture("dkb-giro.csv");
const PAYPAL = fixture("paypal.csv");

async function createUser(name: string) {
  return prisma.user.create({
    data: { name, email: `${name}@example.invalid`, passwordHash: "x" },
  });
}

async function createHousehold(name: string, members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: {
      name,
      memberships: { create: members.map(([userId, role]) => ({ userId, role })) },
    },
  });
}

/** March 2026 with the columns "Fixkosten" and "Essen". */
async function seedMarch(householdId: string) {
  const month = await prisma.month.create({ data: { householdId, year: 2026, month: 3 } });
  const fix = await prisma.expenseColumn.create({
    data: { monthId: month.id, name: "Fixkosten", position: 0 },
  });
  const food = await prisma.expenseColumn.create({
    data: { monthId: month.id, name: "Essen", position: 1 },
  });
  return { month, fix, food };
}

function fileForm(bytes: Uint8Array, name = "umsaetze.csv"): FormData {
  const data = new FormData();
  data.set("file", new File([new Uint8Array(bytes)], name, { type: "text/csv" }));
  return data;
}

async function cafeRows(householdId: string) {
  return prisma.transaction.findMany({
    where: { householdId, counterparty: "Café Beispiel" },
    orderBy: { externalId: "asc" },
  });
}

let anna: { id: string };
let vera: { id: string };
let mallory: { id: string };
let home: { id: string };
let malloryHome: { id: string };

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
  anna = await createUser("anna");
  vera = await createUser("vera");
  mallory = await createUser("mallory");
  home = await createHousehold("Wir zwei", [
    [anna.id, "OWNER"],
    [vera.id, "VIEWER"],
  ]);
  malloryHome = await createHousehold("Mallory", [[mallory.id, "OWNER"]]);
});

describe("import", () => {
  it("stores every booked row once, also when the file comes again", async () => {
    const first = await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    expect(first).toMatchObject({ source: "dkb-giro", total: 5, added: 5, duplicates: 0, skipped: 1 });

    const again = await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    expect(again).toMatchObject({ total: 5, added: 0, duplicates: 5 });

    expect(await prisma.transaction.count({ where: { householdId: home.id } })).toBe(5);
    // Two equal coffees on the same day stay two transactions.
    expect(await cafeRows(home.id)).toHaveLength(2);
  });

  it("keeps households apart: the same file counts separately in each", async () => {
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const other = await importStatement({ householdId: malloryHome.id, userId: mallory.id, bytes: GIRO });
    expect(other.added).toBe(5);
  });

  it("stores amounts, dates and the account exactly", async () => {
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const rent = await prisma.transaction.findFirstOrThrow({
      where: { householdId: home.id, counterparty: "Muster Vermietung" },
    });
    expect(rent.amount.toFixed(2)).toBe("-1050.00");
    expect(rent.bookingDate.toISOString()).toBe("2026-03-25T00:00:00.000Z");
    expect(rent.account).toBe(accountFingerprint(home.id, "DE00120300000000000001"));
    expect(rent.source).toBe("DKB_GIRO");
    expect(rent.createdById).toBe(anna.id);
  });

  it("imports PayPal top-ups and FX legs as ignored, payments into the inbox", async () => {
    await importStatement({ householdId: home.id, userId: anna.id, bytes: PAYPAL });
    const rows = await prisma.transaction.findMany({ where: { householdId: home.id } });
    expect(rows.filter((r) => r.kind === "TRANSFER").every((r) => r.ignored)).toBe(true);
    expect(await countInbox(home.id)).toBe(rows.filter((r) => r.kind === "PAYMENT").length);
  });
});

describe("assigning and rules", () => {
  it("learns a rule from the first assignment and applies it to the rest of the inbox", async () => {
    const { month, food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);

    const result = await assignTransaction({
      householdId: home.id,
      transactionId: cafe.id,
      choice: { kind: "column", columnId: food.id },
      learn: true,
    });
    expect(result).toEqual({ ok: true, alsoAssigned: 1, learned: true });

    const both = await cafeRows(home.id);
    expect(both.map((t) => t.columnId)).toEqual([food.id, food.id]);
    expect(both.map((t) => t.monthId)).toEqual([month.id, month.id]);
    // The second one was assigned by the rule, the first by hand.
    expect(both.filter((t) => t.ruleId !== null)).toHaveLength(1);

    const rule = await prisma.categoryRule.findFirstOrThrow({ where: { householdId: home.id } });
    expect(rule).toMatchObject({ key: "cafe beispiel", section: "EXPENSE", columnName: "Essen" });
  });

  it("applies rules to new imports, by column name in the right month", async () => {
    await seedMarch(home.id);
    const april = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 4 } });
    const aprilFood = await prisma.expenseColumn.create({ data: { monthId: april.id, name: "essen" } });
    await prisma.categoryRule.create({
      data: { householdId: home.id, key: "cafe beispiel", label: "Café Beispiel", section: "EXPENSE", columnName: "Essen" },
    });

    // The same coffees, one month later: new rows, so new ids.
    const aprilFile = Buffer.from(GIRO.toString("utf8").replaceAll(".03.26", ".04.26"));
    const summary = await importStatement({ householdId: home.id, userId: anna.id, bytes: aprilFile });
    expect(summary).toMatchObject({ added: 5, autoAssigned: 2 });

    const aprilCafes = await prisma.transaction.findMany({
      where: { householdId: home.id, monthId: april.id },
    });
    expect(aprilCafes.map((t) => t.columnId)).toEqual([aprilFood.id, aprilFood.id]);
  });

  it("leaves a transaction in the inbox while its month does not exist", async () => {
    await prisma.categoryRule.create({
      data: { householdId: home.id, key: "cafe beispiel", label: "Café", section: "EXPENSE", columnName: "Essen" },
    });
    const summary = await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    expect(summary.autoAssigned).toBe(0);
    expect(await countInbox(home.id)).toBe(5);

    // Once the month is there, applying the rules assigns them.
    await seedMarch(home.id);
    expect(await applyRules(prisma, home.id)).toBe(2);
    expect(await countInbox(home.id)).toBe(3);
  });

  it("never overwrites an assignment made by hand", async () => {
    const { fix, food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [first, second] = await cafeRows(home.id);
    await assignTransaction({
      householdId: home.id,
      transactionId: second.id,
      choice: { kind: "column", columnId: fix.id },
      learn: false,
    });
    await assignTransaction({
      householdId: home.id,
      transactionId: first.id,
      choice: { kind: "column", columnId: food.id },
      learn: true,
    });
    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: second.id } });
    expect(after.columnId).toBe(fix.id);
  });

  it("can move a transaction into another month (salary for next month)", async () => {
    await seedMarch(home.id);
    const april = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 4 } });
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const salary = await prisma.transaction.findFirstOrThrow({
      where: { householdId: home.id, counterparty: "Muster Arbeitgeber AG" },
    });
    const result = await assignTransaction({
      householdId: home.id,
      transactionId: salary.id,
      choice: { kind: "section", section: "INCOME" },
      month: { year: 2026, month: 4 },
      learn: false,
    });
    expect(result.ok).toBe(true);
    expect((await loadMonthActuals(april.id)).income).toBe(2450);
  });

  it("rejects a column from another month and reports a missing month", async () => {
    const { food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);

    expect(
      await assignTransaction({
        householdId: home.id,
        transactionId: cafe.id,
        choice: { kind: "column", columnId: food.id },
        month: { year: 2026, month: 5 },
        learn: false,
      }),
    ).toEqual({ ok: false, reason: "no-month" });

    const may = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 5 } });
    expect(may).toBeTruthy();
    expect(
      await assignTransaction({
        householdId: home.id,
        transactionId: cafe.id,
        choice: { kind: "column", columnId: food.id },
        month: { year: 2026, month: 5 },
        learn: false,
      }),
    ).toEqual({ ok: false, reason: "no-column" });
  });

  it("sends transactions back to the inbox when their column is deleted", async () => {
    const { food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);
    await assignTransaction({
      householdId: home.id,
      transactionId: cafe.id,
      choice: { kind: "column", columnId: food.id },
      learn: true,
    });
    expect(await countInbox(home.id)).toBe(3);

    await prisma.expenseColumn.delete({ where: { id: food.id } });
    expect(await countInbox(home.id)).toBe(5);
    expect(await prisma.transaction.count({ where: { householdId: home.id } })).toBe(5);
  });

  it("ignores by rule, without needing the month", async () => {
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);
    const result = await assignTransaction({
      householdId: home.id,
      transactionId: cafe.id,
      choice: { kind: "ignore" },
      learn: true,
    });
    expect(result).toEqual({ ok: true, alsoAssigned: 1, learned: true });
    expect((await cafeRows(home.id)).every((t) => t.ignored)).toBe(true);
  });
});

describe("actual amounts", () => {
  it("sums assigned EUR transactions per column, refunds included", async () => {
    const { month, fix, food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const all = await prisma.transaction.findMany({ where: { householdId: home.id } });
    const by = (name: string) => all.filter((t) => t.counterparty === name);

    for (const t of by("Café Beispiel")) {
      await assignTransaction({ householdId: home.id, transactionId: t.id, choice: { kind: "column", columnId: food.id }, learn: false });
    }
    for (const t of [...by("Muster Vermietung"), ...by("Beispiel Stadtwerke")]) {
      await assignTransaction({ householdId: home.id, transactionId: t.id, choice: { kind: "column", columnId: fix.id }, learn: false });
    }
    // A refund in the same column lowers what was spent.
    await prisma.transaction.create({
      data: {
        householdId: home.id,
        source: "MANUAL",
        externalId: "manual:refund",
        bookingDate: new Date("2026-03-30T00:00:00Z"),
        amount: new Prisma.Decimal("1.40"),
        monthId: month.id,
        section: "EXPENSE",
        columnId: food.id,
      },
    });

    const actuals = await loadMonthActuals(month.id);
    expect(actuals.byColumn[food.id]).toBeCloseTo(5, 2);
    expect(actuals.byColumn[fix.id]).toBeCloseTo(1135, 2);
    expect(actuals.expenses).toBeCloseTo(1140, 2);
    expect(actuals.income).toBe(0);
  });

  it("does not count ignored or unassigned transactions", async () => {
    const { month } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    expect(await loadMonthActuals(month.id)).toEqual({ income: 0, expenses: 0, ruecklagen: 0, byColumn: {} });
    expect(await prisma.transaction.count({ where: { householdId: home.id, ...INBOX_WHERE } })).toBe(5);
  });
});

describe("authorization (server actions)", () => {
  it("lets an editor import a file", async () => {
    session.userId = anna.id;
    const state = await importTransactions({ status: "idle" }, fileForm(GIRO));
    expect(state).toMatchObject({ status: "done", summary: { added: 5 } });
  });

  it("refuses imports from a viewer", async () => {
    session.userId = vera.id;
    const state = await importTransactions({ status: "idle" }, fileForm(GIRO));
    expect(state.status).toBe("error");
    expect(await prisma.transaction.count()).toBe(0);
  });

  it("explains unknown formats", async () => {
    session.userId = anna.id;
    const state = await importTransactions({ status: "idle" }, fileForm(Buffer.from("a;b;c\n1;2;3")));
    expect(state).toMatchObject({ status: "error" });
    if (state.status === "error") expect(state.message).toMatch(/Dateiformat/);
  });

  it("refuses a viewer's assignment and touches nothing", async () => {
    const { food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);

    session.userId = vera.id;
    const result = await assignAction({ transactionId: cafe.id, choice: { kind: "column", columnId: food.id } });
    expect(result.ok).toBe(false);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: cafe.id } })).columnId).toBeNull();
  });

  it("cannot reach another household's transactions", async () => {
    const { food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);
    await assignTransaction({ householdId: home.id, transactionId: cafe.id, choice: { kind: "column", columnId: food.id }, learn: false });

    session.userId = mallory.id;
    expect(await assignAction({ transactionId: cafe.id, choice: { kind: "ignore" } })).toEqual({
      ok: false,
      reason: "not-found",
    });
    await unassignAction(cafe.id);
    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: cafe.id } });
    expect(after.columnId).toBe(food.id);
    expect(after.ignored).toBe(false);
  });

  it("lets an editor put a transaction back into the inbox", async () => {
    const { food } = await seedMarch(home.id);
    await importStatement({ householdId: home.id, userId: anna.id, bytes: GIRO });
    const [cafe] = await cafeRows(home.id);
    session.userId = anna.id;
    expect(await assignAction({ transactionId: cafe.id, choice: { kind: "column", columnId: food.id }, learn: false })).toMatchObject({ ok: true });
    await unassignAction(cafe.id);
    expect(await countInbox(home.id)).toBe(5);
  });
});

describe("guest demo statement", () => {
  it("parses as a DKB export and the demo rules assign most of a full month", async () => {
    const { buildDemoStatement, DEMO_RULES } = await import("@/lib/demo-statement");
    const { merchantKey } = await import("@/lib/transaction-rules");
    const march = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 3 } });
    await prisma.expenseColumn.createMany({
      data: [
        { monthId: march.id, name: "Fixkosten" },
        { monthId: march.id, name: "Einkäufe / Essen / Leben" },
      ],
    });
    await prisma.categoryRule.createMany({
      data: DEMO_RULES.map((r) => ({
        householdId: home.id,
        key: merchantKey(r.counterparty, null) ?? "",
        label: r.counterparty,
        section: r.section,
        columnName: "columnName" in r ? r.columnName : null,
      })),
    });

    const text = buildDemoStatement(2026, 3, new Date(2026, 5, 1));
    const summary = await importStatement({ householdId: home.id, userId: anna.id, bytes: Buffer.from(text) });
    expect(summary).toMatchObject({ source: "dkb-giro", added: 12, autoAssigned: 8 });
    expect(await countInbox(home.id)).toBe(4);
  });
});
