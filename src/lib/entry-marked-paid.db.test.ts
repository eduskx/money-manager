// Ticking a plan entry as paid by hand (tap on the status icon) against a
// real database: it shows as paid for that month only, leaves the totals
// alone, and only editors of the household may tick. Synthetic data.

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

import { setEntryMarkedPaid } from "@/lib/actions";
import { getOrCreateTemplate, loadMonthView, totalsOfView } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const user = (name: string) => prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

async function household(members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: { name: "Wir", memberships: { create: members.map(([userId, role]) => ({ userId, role })) } },
  });
}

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

async function rentIn(monthId: string) {
  const column = await prisma.expenseColumn.create({ data: { monthId, name: "Fixkosten", position: 0, fixed: true } });
  return prisma.entry.create({
    data: { monthId, section: Section.EXPENSE, columnId: column.id, label: "Miete", amount: 800, dueDay: 1 },
  });
}

describe("entry ticked as paid by hand", () => {
  it("shows as paid for this month only and keeps the totals", async () => {
    const dec = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 12 } });
    const rent = await rentIn(dec.id);
    const before = totalsOfView(await loadMonthView(dec.id));

    session.userId = anna.id;
    await setEntryMarkedPaid(rent.id, true);
    const view = await loadMonthView(dec.id);
    expect(view.columns[0].entries[0]).toMatchObject({ markedPaid: true, paid: 800 });
    expect(totalsOfView(view)).toEqual(before);

    await setEntryMarkedPaid(rent.id, false);
    expect((await loadMonthView(dec.id)).columns[0].entries[0]).toMatchObject({ markedPaid: false, paid: 0 });
  });

  it("is refused for viewers, strangers and the Standardplan", async () => {
    const dec = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 12 } });
    const rent = await rentIn(dec.id);
    const template = await getOrCreateTemplate({ householdId: home.id, userId: anna.id });
    const planRent = await rentIn(template.id);

    session.userId = vera.id; // VIEWER
    await setEntryMarkedPaid(rent.id, true);
    session.userId = mallory.id; // other household
    await setEntryMarkedPaid(rent.id, true);
    session.userId = anna.id;
    await setEntryMarkedPaid(planRent.id, true);

    expect(await prisma.entry.count({ where: { markedPaid: true } })).toBe(0);
  });
});
