// Carry set by hand (Edu's pick B, 2026-12-21) against a real database: the
// chain uses it, the next month chains on from it, an empty input goes back
// to the computed carry, and only editors of the household may set it.
// Synthetic data.

import { Section, type HouseholdRole } from "@prisma/client";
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

import { setCarryOverride } from "@/lib/actions";
import { monthKey } from "@/lib/month";
import { loadMonthChain } from "@/lib/month-chain";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const user = (name: string) => prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

async function household(members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: { name: "Wir", memberships: { create: members.map(([userId, role]) => ({ userId, role })) } },
  });
}

const month = (householdId: string, m: number, income: number) =>
  prisma.month.create({
    data: {
      householdId,
      year: 2026,
      month: m,
      entries: { create: [{ section: Section.INCOME, label: "Gehalt", amount: income }] },
    },
  });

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

describe("carry set by hand", () => {
  it("replaces the computed carry and the next month chains on from it", async () => {
    await month(home.id, 7, 500);
    const aug = await month(home.id, 8, 100);
    await month(home.id, 9, 0);

    session.userId = anna.id;
    expect(await setCarryOverride(aug.id, "487,60")).toBe(true);
    const chain = await loadMonthChain(home.id, true, new Date("2026-07-15T12:00:00Z"));
    expect(chain.get(monthKey(2026, 8))).toMatchObject({ carry: 487.6, carryComputed: 500 });
    expect(chain.get(monthKey(2026, 9))?.carry).toBeCloseTo(587.6, 2);

    expect(await setCarryOverride(aug.id, "")).toBe(true);
    const back = await loadMonthChain(home.id, true, new Date("2026-07-15T12:00:00Z"));
    expect(back.get(monthKey(2026, 8))).toMatchObject({ carry: 500, carryComputed: null });
  });

  it("refuses viewers and strangers", async () => {
    const aug = await month(home.id, 8, 100);
    for (const id of [vera.id, mallory.id]) {
      session.userId = id;
      expect(await setCarryOverride(aug.id, "1")).toBe(false);
    }
    const row = await prisma.month.findUniqueOrThrow({ where: { id: aug.id } });
    expect(row.carryOverride).toBeNull();
  });
});
