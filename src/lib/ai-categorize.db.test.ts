// The optional Claude step against a real database, with a fake classifier
// (no network). All data is synthetic.

import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: vi.fn() }));

import { learnRulesWithClaude, type AiConfig, type Classify } from "@/lib/ai-categorize";
import { prisma } from "@/lib/prisma";
import { applyRules } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

const config: AiConfig = { apiKey: "test", model: "test", allowedEmails: new Set(["edu@example.invalid"]) };

let householdId: string;
let seq = 0;

async function tx(counterparty: string, amount = -12, purpose: string | null = null) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date("2026-03-10T00:00:00Z"),
      amount: new Prisma.Decimal(amount),
      counterparty,
      purpose,
    },
  });
}

async function setup(email: string, isGuest = false) {
  const user = await prisma.user.create({ data: { name: "u", email, passwordHash: "x", isGuest } });
  householdId = (
    await prisma.household.create({
      data: { name: "Wir", memberships: { create: [{ userId: user.id, role: "OWNER" }] } },
    })
  ).id;
  const month = await prisma.month.create({ data: { householdId, year: 2026, month: 3 } });
  await prisma.expenseColumn.createMany({
    data: [
      { monthId: month.id, name: "Essen", position: 0 },
      { monthId: month.id, name: "Freizeit", position: 1 },
    ],
  });
}

beforeEach(async () => {
  await resetDatabase();
});

describe("learnRulesWithClaude", () => {
  it("asks once per merchant, turns sure answers into rules and remembers unsure ones", async () => {
    await setup("edu@example.invalid");
    await tx("Baeckerei Korn");
    await tx("Baeckerei Korn");
    await tx("Kino Lichtspiel");
    await tx("Firma XY");
    await tx("Gehalt AG", 2000); // money in: never sent

    const seen: string[][] = [];
    const classify: Classify = async (merchants, columns) => {
      seen.push(merchants);
      expect(columns).toEqual(["Essen", "Freizeit"]);
      return new Map(
        merchants.map((m, i) => [i, m.startsWith("Baeckerei") ? "Essen" : m.startsWith("Kino") ? "Freizeit" : null]),
      );
    };

    expect(await learnRulesWithClaude(prisma, householdId, { config, classify })).toBe(2);
    expect(seen[0].sort()).toEqual(["Baeckerei Korn", "Firma XY", "Kino Lichtspiel"]);
    expect(await applyRules(prisma, householdId)).toBe(3);
    expect(await prisma.merchantGuess.count({ where: { householdId } })).toBe(3);

    // Second run: nobody left to ask.
    expect(await learnRulesWithClaude(prisma, householdId, { config, classify })).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it("never replaces a rule made by hand", async () => {
    await setup("edu@example.invalid");
    await tx("Baeckerei Korn");
    // A rule that already exists is not asked about at all.
    await prisma.categoryRule.create({
      data: { householdId, key: "baeckerei korn", label: "x", section: "EXPENSE", columnName: "Freizeit" },
    });
    const classify = vi.fn<Classify>(async () => new Map([[0, "Essen"]]));
    expect(await learnRulesWithClaude(prisma, householdId, { config, classify })).toBe(0);
    expect(classify).not.toHaveBeenCalled();
  });

  it("does nothing without key, for strangers and for guests", async () => {
    const classify = vi.fn<Classify>(async () => new Map());
    await setup("stranger@example.invalid");
    await tx("Baeckerei Korn");
    expect(await learnRulesWithClaude(prisma, householdId, { config: null, classify })).toBe(0);
    expect(await learnRulesWithClaude(prisma, householdId, { config, classify })).toBe(0);

    await resetDatabase();
    await setup("edu@example.invalid", true);
    await tx("Baeckerei Korn");
    expect(await learnRulesWithClaude(prisma, householdId, { config, classify })).toBe(0);
    expect(classify).not.toHaveBeenCalled();
  });

  it("survives a failing request and asks again next time", async () => {
    await setup("edu@example.invalid");
    await tx("Baeckerei Korn");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing: Classify = async () => {
      throw new Error("network");
    };
    expect(await learnRulesWithClaude(prisma, householdId, { config, classify: failing })).toBe(0);
    expect(await prisma.merchantGuess.count()).toBe(0);
    warn.mockRestore();
  });
});
