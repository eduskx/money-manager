// Authorization per household, tested against a real database.
//
// The server actions run unchanged; only the session (`@/auth`) and Next's
// request helpers are replaced. Every "cannot" test checks the database
// afterwards, not a return value: a silent no-op is the expected behaviour.

import bcrypt from "bcryptjs";
import { Prisma, type HouseholdRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
// actions.ts only needs AuthError from next-auth; the real package pulls in
// Next's server runtime, which does not load outside Next.
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
}));

import { prisma } from "@/lib/prisma";
import {
  addEntry,
  addQuickEntry,
  loadQuickAddOptions,
  addSavingsAccount,
  addTagesgeldEntry,
  clearTemplate,
  deleteAccount,
  deleteAllMonths,
  deleteEntry,
  deleteExpenseColumn,
  deleteSavingsAccount,
  createMonthPlan,
  renameExpenseColumn,
  renameSavingsAccount,
  setCarryOver,
  setColumnLimit,
  setSavingsAccountType,
  setSavingsTarget,
  updateEntry,
  updateTagesgeldEntry,
} from "@/lib/actions";
import { createCategory } from "@/lib/category-create-actions";
import {
  getActiveHousehold,
  memberOf,
  requireMembership,
} from "@/lib/household";
import { getMonth } from "@/lib/month";
import { loadMonthChain } from "@/lib/month-chain";
import { getSavingsAccount, loadAccountSummaries } from "@/lib/tagesgeld";
import { createGuestUser, deleteExpiredGuests } from "@/lib/guest";
import { form, resetDatabase } from "@/test/db";

const PASSWORD = "richtig-geheim";

async function createUser(name: string, opts: { isGuest?: boolean; createdAt?: Date } = {}) {
  return prisma.user.create({
    data: {
      name,
      email: `${name}@example.invalid`,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      ...opts,
    },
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

/** One real month with one income row and one expense column + row. */
async function seedMonth(householdId: string) {
  const month = await prisma.month.create({
    data: { householdId, year: 2026, month: 12 },
  });
  const column = await prisma.expenseColumn.create({
    data: { monthId: month.id, name: "Fixkosten" },
  });
  const entry = await prisma.entry.create({
    data: {
      monthId: month.id,
      section: "INCOME",
      label: "Gehalt",
      amount: new Prisma.Decimal(2000),
    },
  });
  return { month, column, entry };
}

async function seedAccount(householdId: string) {
  const account = await prisma.savingsAccount.create({
    data: { householdId, name: "Tagesgeld" },
  });
  const block = await prisma.tagesgeldBlock.create({
    data: { accountId: account.id, kind: "EINNAHMEN", name: "Einnahmen" },
  });
  const entry = await prisma.tagesgeldEntry.create({
    data: { blockId: block.id, label: "Zinsen", amount: new Prisma.Decimal(10), year: 2026 },
  });
  return { account, block, entry };
}

function actAs(userId: string) {
  session.userId = userId;
}

// Fixture: Anna owns "Wir zwei" with Ben as EDITOR and Vera as VIEWER.
// Mallory owns her own household and is no member of "Wir zwei".
let anna: { id: string };
let ben: { id: string };
let vera: { id: string };
let mallory: { id: string };
let shared: { id: string };
let malloryHome: { id: string };
let data: Awaited<ReturnType<typeof seedMonth>>;
let savings: Awaited<ReturnType<typeof seedAccount>>;

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;

  anna = await createUser("anna");
  ben = await createUser("ben");
  vera = await createUser("vera");
  mallory = await createUser("mallory");

  shared = await createHousehold("Wir zwei", [
    [anna.id, "OWNER"],
    [ben.id, "EDITOR"],
    [vera.id, "VIEWER"],
  ]);
  malloryHome = await createHousehold("Mallory", [[mallory.id, "OWNER"]]);

  data = await seedMonth(shared.id);
  savings = await seedAccount(shared.id);
  // A second account, so "never delete the last account" does not hide a
  // missing authorization check.
  await prisma.savingsAccount.create({ data: { householdId: shared.id, name: "Urlaub" } });
});

const entryAmount = async () =>
  Number((await prisma.entry.findUniqueOrThrow({ where: { id: data.entry.id } })).amount);

describe("a non-member cannot read another household", () => {
  it("finds nothing through the membership filter", async () => {
    const months = await prisma.month.findMany({
      where: { household: memberOf(mallory.id, "VIEWER") },
    });
    expect(months).toEqual([]);
    expect(await requireMembership(mallory.id, shared.id, "VIEWER")).toBeNull();
  });

  it("only ever sees their own active household", async () => {
    const active = await getActiveHousehold(mallory.id);
    expect(active.id).toBe(malloryHome.id);
    expect(await getMonth(active.id, 2026, 12)).toBeNull();
    expect((await loadMonthChain(active.id)).size).toBe(0);
    expect(await getSavingsAccount(active.id, savings.account.id)).toBeNull();
    const summaries = await loadAccountSummaries({ householdId: active.id, userId: mallory.id });
    expect(summaries.map((a) => a.id)).not.toContain(savings.account.id);
  });
});

describe("a non-member cannot change another household", () => {
  beforeEach(() => actAs(mallory.id));

  it("cannot edit, add or delete budget rows", async () => {
    await updateEntry(form({ id: data.entry.id, label: "Hack", amount: "1" }));
    await addEntry(form({ monthId: data.month.id, section: "INCOME", label: "Hack", amount: "1" }));
    await addEntry(
      form({ monthId: data.month.id, section: "EXPENSE", columnId: data.column.id, label: "Hack", amount: "1" }),
    );
    await deleteEntry(form({ id: data.entry.id }));

    expect(await entryAmount()).toBe(2000);
    expect(await prisma.entry.count({ where: { monthId: data.month.id } })).toBe(1);
  });

  it("cannot touch expense columns", async () => {
    await createCategory({ monthId: data.month.id, name: "Hack", emoji: null, estimate: null, everyMonth: true });
    await renameExpenseColumn(form({ id: data.column.id, name: "Hack" }));
    await setColumnLimit(form({ id: data.column.id, limit: "1" }));
    await deleteExpenseColumn(form({ id: data.column.id }));

    const columns = await prisma.expenseColumn.findMany({ where: { monthId: data.month.id } });
    expect(columns.map((c) => c.name)).toEqual(["Fixkosten"]);
    expect(columns[0].budgetLimit).toBeNull();
  });

  it("cannot touch savings accounts or their entries", async () => {
    await renameSavingsAccount(form({ id: savings.account.id, name: "Hack" }));
    await addTagesgeldEntry(form({ blockId: savings.block.id, label: "Hack", amount: "1", year: 2026 }));
    await updateTagesgeldEntry(form({ id: savings.entry.id, label: "Hack", amount: "999" }));
    await setSavingsAccountType(form({ id: savings.account.id, type: "DEPOT" }));
    await setSavingsTarget(form({ id: savings.account.id, target: "1" }));
    await expect(deleteSavingsAccount(form({ id: savings.account.id }))).resolves.toBeUndefined();

    const account = await prisma.savingsAccount.findUnique({ where: { id: savings.account.id } });
    expect(account?.name).toBe("Tagesgeld");
    expect(account?.type).toBe("TAGESGELD");
    expect(account?.targetAmount).toBeNull();
    const entries = await prisma.tagesgeldEntry.findMany({ where: { blockId: savings.block.id } });
    expect(entries).toHaveLength(1);
    expect(Number(entries[0].amount)).toBe(10);
  });

  it("acts only on their own household when using household-wide actions", async () => {
    await createMonthPlan(form({ year: 2026, month: 11 }));
    await deleteAllMonths().catch(() => {}); // ends in a redirect
    await setCarryOver(false);

    expect(await getMonth(shared.id, 2026, 12)).not.toBeNull();
    expect(await getMonth(shared.id, 2026, 11)).toBeNull();
    expect(await getMonth(malloryHome.id, 2026, 11)).toBeNull(); // deleted again
    const sharedNow = await prisma.household.findUniqueOrThrow({ where: { id: shared.id } });
    expect(sharedNow.carryOver).toBe(true);
  });
});

describe("a viewer can read but not change", () => {
  beforeEach(() => actAs(vera.id));

  it("sees the shared household", async () => {
    const active = await getActiveHousehold(vera.id);
    expect(active).toMatchObject({ id: shared.id, role: "VIEWER" });
    expect(await getMonth(active.id, 2026, 12)).not.toBeNull();
  });

  it("cannot run any write action", async () => {
    await updateEntry(form({ id: data.entry.id, label: "Neu", amount: "1" }));
    await addEntry(form({ monthId: data.month.id, section: "INCOME", label: "Neu", amount: "1" }));
    await createCategory({ monthId: data.month.id, name: "Neu", emoji: null, estimate: null, everyMonth: true });
    await setColumnLimit(form({ id: data.column.id, limit: "50" }));
    await createMonthPlan(form({ year: 2026, month: 11 }));
    await addSavingsAccount();
    await clearTemplate();
    await setCarryOver(false);

    expect(await entryAmount()).toBe(2000);
    expect(await prisma.entry.count({ where: { monthId: data.month.id } })).toBe(1);
    expect(await prisma.expenseColumn.count({ where: { monthId: data.month.id } })).toBe(1);
    expect(await getMonth(shared.id, 2026, 11)).toBeNull();
    expect(await prisma.savingsAccount.count({ where: { householdId: shared.id } })).toBe(2);
    const sharedNow = await prisma.household.findUniqueOrThrow({ where: { id: shared.id } });
    expect(sharedNow.carryOver).toBe(true);
  });
});

describe("an editor can change the shared household", () => {
  beforeEach(() => actAs(ben.id));

  it("edits rows and imports months", async () => {
    await updateEntry(form({ id: data.entry.id, label: "Gehalt", amount: "=2000+500" }));
    await createMonthPlan(form({ year: 2026, month: 11 }));

    expect(await entryAmount()).toBe(2500);
    const imported = await getMonth(shared.id, 2026, 11);
    expect(imported).not.toBeNull();
    // Legacy column records who created it (rollback safety).
    expect(imported?.userId).toBe(ben.id);
  });

  it("sets and clears a column limit, and a month import copies it", async () => {
    await setColumnLimit(form({ id: data.column.id, limit: "=300+99,999" }));
    let column = await prisma.expenseColumn.findUniqueOrThrow({ where: { id: data.column.id } });
    expect(Number(column.budgetLimit)).toBe(400);

    await setColumnLimit(form({ id: data.column.id, limit: "-5" })); // ignored
    column = await prisma.expenseColumn.findUniqueOrThrow({ where: { id: data.column.id } });
    expect(Number(column.budgetLimit)).toBe(400);

    await setColumnLimit(form({ id: data.column.id, limit: "" }));
    column = await prisma.expenseColumn.findUniqueOrThrow({ where: { id: data.column.id } });
    expect(column.budgetLimit).toBeNull();

    const templateColumn = await prisma.expenseColumn.create({
      data: { name: "Essen", position: 7, month: { connect: { id: await templateIdOf(shared.id) } } },
    });
    await setColumnLimit(form({ id: templateColumn.id, limit: "250" }));
    await createMonthPlan(form({ year: 2026, month: 10 }));
    const october = await getMonth(shared.id, 2026, 10);
    const copied = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: october!.id, name: "Essen" } });
    expect(Number(copied.budgetLimit)).toBe(250);
  });
});

describe("savings account types", () => {
  beforeEach(() => actAs(ben.id));

  it("creates an account of the chosen type and opens it", async () => {
    const url = await addSavingsAccount(form({ type: "GOAL" })).catch((e: Error) => e.message);
    const created = await prisma.savingsAccount.findFirstOrThrow({
      where: { householdId: shared.id, type: "GOAL" },
    });
    expect(url).toBe(`redirect:/dashboard/sparkonten/${created.id}`);
    expect(created.name).toBe("Notgroschen");
  });

  it("takes name, target and starting balance from the second step", async () => {
    await addSavingsAccount(form({ type: "GOAL", name: " Fahrrad ", target: "1.500", balance: "250" })).catch(() => {});
    const created = await prisma.savingsAccount.findFirstOrThrow({
      where: { householdId: shared.id, name: "Fahrrad" },
      include: { blocks: { include: { entries: true } } },
    });
    expect(Number(created.targetAmount)).toBe(1500);
    expect(created.blocks).toHaveLength(1);
    expect(created.blocks[0].kind).toBe("EINNAHMEN");
    expect(created.blocks[0].entries.map((e) => [e.label, Number(e.amount)])).toEqual([["Startguthaben", 250]]);
  });

  it("creates nothing when an amount makes no sense", async () => {
    const before = await prisma.savingsAccount.count();
    await addSavingsAccount(form({ type: "TAGESGELD", balance: "viel" }));
    expect(await prisma.savingsAccount.count()).toBe(before);
  });

  it("falls back to Tagesgeld for an unknown type", async () => {
    await addSavingsAccount(form({ type: "LOTTO" })).catch(() => {});
    const types = await prisma.savingsAccount.findMany({
      where: { householdId: shared.id },
      select: { type: true },
    });
    expect(types.every((t) => t.type === "TAGESGELD")).toBe(true);
  });

  it("sets, rejects and clears a goal target and switches the type", async () => {
    const id = savings.account.id;
    await setSavingsTarget(form({ id, target: "=250*12" }));
    let account = await prisma.savingsAccount.findUniqueOrThrow({ where: { id } });
    expect(Number(account.targetAmount)).toBe(3000);

    await setSavingsTarget(form({ id, target: "0" })); // ignored
    await setSavingsTarget(form({ id, target: "abc" })); // ignored
    account = await prisma.savingsAccount.findUniqueOrThrow({ where: { id } });
    expect(Number(account.targetAmount)).toBe(3000);

    await setSavingsTarget(form({ id, target: "" }));
    await setSavingsAccountType(form({ id, type: "DEPOT" }));
    account = await prisma.savingsAccount.findUniqueOrThrow({ where: { id } });
    expect(account.targetAmount).toBeNull();
    expect(account.type).toBe("DEPOT");
  });

  it("puts a subtitle per type on the overview", async () => {
    await setSavingsAccountType(form({ id: savings.account.id, type: "GOAL" }));
    await setSavingsTarget(form({ id: savings.account.id, target: "3000" }));
    const [summary] = await loadAccountSummaries({ householdId: shared.id, userId: ben.id });
    expect(summary.saldo).toBe(10);
    expect(summary.subtitle.replace(/\u00a0/g, " ")).toBe("Ziel 3.000 €");
  });
});

async function templateIdOf(householdId: string) {
  const template = await prisma.month.findFirst({ where: { householdId, isTemplate: true } });
  if (template) return template.id;
  const created = await prisma.month.create({ data: { householdId, isTemplate: true } });
  return created.id;
}

describe("the add sheet (quick entry)", () => {
  const idle = { status: "idle" } as const;
  const expense = () =>
    form({ kind: "EXPENSE", year: 2026, month: 12, label: "Bäcker", amount: "4,50", columnId: data.column.id });

  it("lets an editor record an expense (a manual transaction) in a column of the active household", async () => {
    actAs(ben.id);
    const options = await loadQuickAddOptions(2026, 12);
    expect(options).toEqual({ status: "ready", columns: [{ id: data.column.id, name: "Fixkosten" }] });

    const result = await addQuickEntry(idle, expense());
    expect(result.status).toBe("saved");
    const row = await prisma.transaction.findFirstOrThrow({ where: { counterparty: "Bäcker" } });
    expect(row).toMatchObject({
      householdId: shared.id,
      source: "MANUAL",
      monthId: data.month.id,
      columnId: data.column.id,
      section: "EXPENSE",
      createdById: ben.id,
    });
    expect(Number(row.amount)).toBe(-4.5);
    // The plan stays as it was.
    expect(await prisma.entry.count({ where: { monthId: data.month.id } })).toBe(1);
  });

  it("reports a month that does not exist yet", async () => {
    actAs(ben.id);
    expect(await loadQuickAddOptions(2026, 11)).toEqual({ status: "missing" });
    const result = await addQuickEntry(idle, form({ kind: "INCOME", year: 2026, month: 11, label: "Bonus", amount: "100" }));
    expect(result).toEqual({ status: "error", message: "Diesen Monat gibt es noch nicht." });
  });

  it("refuses viewers", async () => {
    actAs(vera.id);
    expect(await loadQuickAddOptions(2026, 12)).toEqual({ status: "readonly" });
    expect((await addQuickEntry(idle, expense())).status).toBe("error");
    expect(await prisma.transaction.count()).toBe(0);
  });

  it("never writes into another household's column", async () => {
    actAs(mallory.id);
    await seedMonth(malloryHome.id);
    // Mallory's own December exists, but the column id belongs to "Wir zwei".
    const result = await addQuickEntry(idle, expense());
    expect(result).toEqual({ status: "error", message: "Diese Kategorie gibt es nicht mehr." });
    expect(await prisma.transaction.count()).toBe(0);
  });
});

describe("deleting an account", () => {
  it("removes sole households but keeps shared ones", async () => {
    const annaHome = await createHousehold("Anna", [[anna.id, "OWNER"]]);
    await seedMonth(annaHome.id);
    actAs(anna.id);

    await deleteAccount({}, form({ password: PASSWORD }));

    expect(await prisma.user.findUnique({ where: { id: anna.id } })).toBeNull();
    expect(await prisma.household.findUnique({ where: { id: annaHome.id } })).toBeNull();
    expect(await prisma.month.count({ where: { householdId: annaHome.id } })).toBe(0);
    expect(await prisma.household.findUnique({ where: { id: shared.id } })).not.toBeNull();
    expect(await getMonth(shared.id, 2026, 12)).not.toBeNull();
  });
});

describe("guest seed", () => {
  it("puts the demo data into the guest's own household", async () => {
    const { email } = await createGuestUser();
    const guest = await prisma.user.findUniqueOrThrow({ where: { email } });
    const active = await getActiveHousehold(guest.id);

    expect(active.role).toBe("OWNER");
    expect(await prisma.month.count({ where: { householdId: active.id } })).toBeGreaterThan(1);
    expect(await prisma.savingsAccount.count({ where: { householdId: active.id } })).toBe(3); // one per type
    // Demo transactions through the real import path, most assigned by rules.
    const transactions = await prisma.transaction.findMany({ where: { householdId: active.id } });
    expect(transactions.length).toBeGreaterThan(0);
    expect(transactions.some((t) => t.ruleId !== null)).toBe(true);
    expect(await prisma.categoryRule.count({ where: { householdId: active.id } })).toBe(7);
  });
});

describe("guest cleanup", () => {
  it("deletes expired guests with their households, nothing else", async () => {
    const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const guest = await createUser("gast", { isGuest: true, createdAt: old });
    const guestHome = await createHousehold("Gast", [[guest.id, "OWNER"]]);
    await seedMonth(guestHome.id);
    // An expired guest who is also in a real household must not take it along.
    await prisma.membership.create({
      data: { userId: guest.id, householdId: shared.id, role: "VIEWER" },
    });

    expect(await deleteExpiredGuests()).toBe(1);

    expect(await prisma.household.findUnique({ where: { id: guestHome.id } })).toBeNull();
    expect(await prisma.household.findUnique({ where: { id: shared.id } })).not.toBeNull();
    expect(await prisma.household.findUnique({ where: { id: malloryHome.id } })).not.toBeNull();
  });
});

describe("a brand-new user", () => {
  it("gets a personal household on first use, only once", async () => {
    const newbie = await createUser("neu");
    const [a, b] = await Promise.all([
      getActiveHousehold(newbie.id),
      getActiveHousehold(newbie.id),
    ]);
    expect(a.id).toBe(b.id);
    expect(a.role).toBe("OWNER");
    expect(await prisma.membership.count({ where: { userId: newbie.id } })).toBe(1);
  });
});
