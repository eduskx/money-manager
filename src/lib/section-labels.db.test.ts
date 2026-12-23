// Own names and emojis of Einnahmen, Rücklagen and the Raten row: who may
// change them and that they reach the texts built on the server.

import type { HouseholdRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { renameSection, setSectionEmoji } from "@/lib/section-label-actions";
import { loadMonthTransactions } from "@/lib/transactions";
import { form, resetDatabase } from "@/test/db";

let householdId: string;

/** Signs in a member of the household with this role. */
async function actAs(role: HouseholdRole) {
  const user = await prisma.user.create({
    data: {
      name: role,
      email: `${role}@example.invalid`,
      passwordHash: "x",
      memberships: { create: { householdId, role } },
    },
  });
  session.userId = user.id;
}

const stored = () => prisma.household.findUniqueOrThrow({ where: { id: householdId } });

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
  householdId = (await prisma.household.create({ data: { name: "Wir zwei" } })).id;
});

describe("own section names and emojis", () => {
  it("an editor changes and resets them", async () => {
    await actAs("EDITOR");
    await renameSection(form({ id: "INCOME", name: " Gehalt & Co. " }));
    await setSectionEmoji(form({ id: "RUECKLAGE", emoji: "🏦" }));
    await setSectionEmoji(form({ id: "INSTALLMENTS", emoji: "💳" }));
    expect(await stored()).toMatchObject({
      name: "Wir zwei",
      incomeName: "Gehalt & Co.",
      incomeEmoji: null,
      reserveName: null,
      reserveEmoji: "🏦",
      installmentEmoji: "💳",
    });

    await renameSection(form({ id: "INCOME", name: "" }));
    await setSectionEmoji(form({ id: "RUECKLAGE", emoji: "" }));
    expect(await stored()).toMatchObject({ incomeName: null, reserveEmoji: null });
  });

  it("ignores the Raten name, unknown targets and text as an emoji", async () => {
    await actAs("OWNER");
    await renameSection(form({ id: "INSTALLMENTS", name: "Kredite" }));
    await renameSection(form({ id: "EXPENSE", name: "Kosten" }));
    await setSectionEmoji(form({ id: "INCOME", emoji: "abc" }));
    expect(await stored()).toMatchObject({ incomeName: null, reserveName: null, incomeEmoji: null, installmentEmoji: null });
  });

  it("a viewer and a stranger change nothing", async () => {
    await actAs("VIEWER");
    await renameSection(form({ id: "INCOME", name: "Hack" }));
    await setSectionEmoji(form({ id: "INSTALLMENTS", emoji: "💳" }));
    session.userId = null;
    await renameSection(form({ id: "INCOME", name: "Hack" }));
    expect(await stored()).toMatchObject({ incomeName: null, installmentEmoji: null });
  });

  it("names bookings after the household's own word", async () => {
    await actAs("EDITOR");
    const month = await prisma.month.create({ data: { householdId, year: 2026, month: 12 } });
    await prisma.transaction.create({
      data: {
        householdId,
        externalId: "t1",
        source: "MANUAL",
        kind: "PAYMENT",
        bookingDate: new Date("2026-12-03"),
        amount: 100,
        currency: "EUR",
        monthId: month.id,
        section: "INCOME",
      },
    });
    expect((await loadMonthTransactions(householdId, 2026, 12))[0].assignedTo).toBe("Einnahme");
    await renameSection(form({ id: "INCOME", name: "Gehalt" }));
    expect((await loadMonthTransactions(householdId, 2026, 12))[0].assignedTo).toBe("Gehalt");
  });
});
