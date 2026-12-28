// The rules page against a real database: listing, pointing a rule
// elsewhere (rule-assigned rows move, manual ones stay), delete + undo, and
// that nobody edits another household's rules.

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

import { prisma } from "@/lib/prisma";
import { changeRuleTarget, removeRule, undoRemoveRule } from "@/lib/category-rule-actions";
import { loadRule, loadRules } from "@/lib/category-rules";
import { applyRules, loadRuleTransactions } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

async function createUser(name: string) {
  return prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });
}

async function createHousehold(name: string, members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: { name, memberships: { create: members.map(([userId, role]) => ({ userId, role })) } },
  });
}

let seq = 0;
function tx(householdId: string, counterparty: string, day: number, amount = -10) {
  seq += 1;
  return prisma.transaction.create({
    data: {
      householdId,
      source: "DKB_GIRO",
      externalId: `t${seq}`,
      bookingDate: new Date(Date.UTC(2026, 2, day)),
      amount: new Prisma.Decimal(amount),
      counterparty,
    },
  });
}

async function setup() {
  const edu = await createUser("edu");
  const pia = await createUser("pia");
  const home = await createHousehold("Zuhause", [
    [edu.id, "OWNER"],
    [pia.id, "VIEWER"],
  ]);
  await prisma.user.update({ where: { id: edu.id }, data: { activeHouseholdId: home.id } });
  await prisma.user.update({ where: { id: pia.id }, data: { activeHouseholdId: home.id } });
  const month = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 3 } });
  const fix = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Fixkosten", position: 0 } });
  const food = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Essen", position: 1 } });
  const rule = await prisma.categoryRule.create({
    data: { householdId: home.id, key: "rewe", label: "REWE", section: "EXPENSE", columnName: "Fixkosten" },
  });
  const a = await tx(home.id, "REWE", 3);
  const b = await tx(home.id, "REWE", 10);
  await applyRules(prisma, home.id);
  // Assigned by hand to Essen: not the rule's business.
  const manual = await tx(home.id, "REWE", 12);
  await prisma.transaction.update({
    where: { id: manual.id },
    data: { monthId: month.id, section: "EXPENSE", columnId: food.id },
  });
  return { edu, pia, home, month, fix, food, rule, a, b, manual };
}

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
});

describe("rules page", () => {
  it("lists rules with their count and flags a missing column", async () => {
    const { home } = await setup();
    await prisma.categoryRule.create({
      data: { householdId: home.id, key: "bahn", label: "Bahn", section: "EXPENSE", columnName: "Urlaub" },
    });
    const { rules, columnNames } = await loadRules(home.id);
    expect(columnNames).toEqual(["Fixkosten", "Essen"]);
    expect(rules.map((r) => [r.label, r.count, r.columnMissing])).toEqual([
      ["Bahn", 0, true],
      ["REWE", 2, false],
    ]);
  });

  it("marks a rule from the Claude step until someone changes it", async () => {
    const { edu, home, rule } = await setup();
    await prisma.merchantGuess.create({ data: { householdId: home.id, key: "rewe", columnName: "Fixkosten" } });
    expect((await loadRules(home.id)).rules[0].suggested).toBe(true);

    session.userId = edu.id;
    await changeRuleTarget(rule.id, { ignore: false, section: "EXPENSE", columnName: "Essen" });
    expect((await loadRules(home.id)).rules[0].suggested).toBe(false);
  });

  it("moves rule-assigned transactions to the new column, keeps manual ones", async () => {
    const { edu, rule, food, a, b, manual } = await setup();
    session.userId = edu.id;
    const res = await changeRuleTarget(rule.id, { ignore: false, section: "EXPENSE", columnName: "Essen" });
    expect(res).toEqual({ ok: true, moved: 2 });

    const rows = await prisma.transaction.findMany({ where: { id: { in: [a.id, b.id, manual.id] } } });
    expect(rows.every((t) => t.columnId === food.id)).toBe(true);
    expect(rows.find((t) => t.id === manual.id)?.ruleId).toBeNull();
    expect((await prisma.categoryRule.findUnique({ where: { id: rule.id } }))?.columnName).toBe("Essen");
  });

  it("ignores, and back to income keeps the month", async () => {
    const { edu, rule, month, a } = await setup();
    session.userId = edu.id;
    await changeRuleTarget(rule.id, { ignore: true });
    let row = await prisma.transaction.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ ignored: true, monthId: null, ruleId: rule.id });

    await changeRuleTarget(rule.id, { ignore: false, section: "INCOME" });
    row = await prisma.transaction.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ ignored: false, monthId: month.id, section: "INCOME", columnId: null });
  });

  it("sends rows back to the inbox when the month lacks the column", async () => {
    const { edu, rule, a, food } = await setup();
    session.userId = edu.id;
    await changeRuleTarget(rule.id, { ignore: false, section: "EXPENSE", columnName: "Urlaub" });
    const row = await prisma.transaction.findUniqueOrThrow({ where: { id: a.id } });
    // Back in the inbox, the automatic steps run again: REWE is on the
    // built-in merchant list, so it lands in "Essen" as a guess.
    expect(row).toMatchObject({ ruleId: null, columnId: food.id, autoReason: "MERCHANT_LIST" });
  });

  it("deletes a rule, keeps the assignments, and undo brings it back", async () => {
    const { edu, rule, fix, a, home } = await setup();
    session.userId = edu.id;
    const deleted = await removeRule(rule.id);
    expect(deleted).toEqual({
      key: "rewe",
      label: "REWE",
      monthOffset: 0,
      target: { ignore: false, section: "EXPENSE", columnName: "Fixkosten" },
    });
    expect(await prisma.categoryRule.count()).toBe(0);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: a.id } })).columnId).toBe(fix.id);

    await undoRemoveRule(deleted!);
    expect(await prisma.categoryRule.count({ where: { householdId: home.id, key: "rewe" } })).toBe(1);
  });

  it("lists only what the rule assigned, by month, never across households", async () => {
    const { home, rule, a, b, manual } = await setup();
    const groups = await loadRuleTransactions(home.id, rule.id);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ year: 2026, month: 3 });
    expect(groups[0].columns?.map((c) => c.name)).toEqual(["Fixkosten", "Essen"]);
    expect(groups[0].items.map((t) => t.id)).toEqual([b.id, a.id]);
    expect(groups[0].items.some((t) => t.id === manual.id)).toBe(false);

    const found = await loadRule(home.id, rule.id);
    expect(found?.rule).toMatchObject({ label: "REWE", count: 2 });

    const other = await createHousehold("Fremd", []);
    expect(await loadRule(other.id, rule.id)).toBeNull();
    expect(await loadRuleTransactions(other.id, rule.id)).toEqual([]);
  });

  it("a viewer or another household changes nothing", async () => {
    const { pia, rule } = await setup();
    session.userId = pia.id;
    expect(await changeRuleTarget(rule.id, { ignore: true })).toEqual({ ok: false });
    expect(await removeRule(rule.id)).toBeNull();

    const mallory = await createUser("mallory");
    const own = await createHousehold("Mallory", [[mallory.id, "OWNER"]]);
    await prisma.user.update({ where: { id: mallory.id }, data: { activeHouseholdId: own.id } });
    session.userId = mallory.id;
    expect(await changeRuleTarget(rule.id, { ignore: true })).toEqual({ ok: false });
    expect(await removeRule(rule.id)).toBeNull();
    expect(await prisma.categoryRule.count()).toBe(1);
  });
});
