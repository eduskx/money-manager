// "Abos & Verträge" choices against a real database (P6): rent and
// installment payments never count, "Kein Abo" hides and comes back, own
// subscriptions join the list, and a VIEWER changes nothing.

import { Prisma, Section, TransactionSource } from "@prisma/client";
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
import {
  createOwnSubscription,
  editOwnSubscription,
  removeOwnSubscription,
  setSubscriptionHidden,
} from "@/lib/subscription-actions";
import { loadSubscriptionList } from "@/lib/transaction-search";
import { resetDatabase } from "@/test/db";

const TODAY = new Date("2026-12-17T12:00:00Z");
const DATES = ["2026-10-03", "2026-11-03", "2026-12-03"];

async function setup(role: "OWNER" | "VIEWER" = "OWNER") {
  const user = await prisma.user.create({ data: { name: "a", email: "a@example.invalid", passwordHash: "x" } });
  const household = await prisma.household.create({
    data: { name: "H", memberships: { create: [{ userId: user.id, role }] } },
  });
  await prisma.user.update({ where: { id: user.id }, data: { activeHouseholdId: household.id } });
  session.userId = user.id;
  return household;
}

let seq = 0;
async function monthly(householdId: string, counterparty: string, amount: string, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) {
  for (const d of DATES) {
    await prisma.transaction.create({
      data: {
        householdId,
        source: TransactionSource.DKB_GIRO,
        externalId: `t${seq++}`,
        bookingDate: new Date(`${d}T00:00:00Z`),
        amount: new Prisma.Decimal(amount),
        counterparty,
        ...extra,
      },
    });
  }
}

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
});

describe("subscription list", () => {
  it("leaves out rent and installments", async () => {
    const household = await setup();
    const month = await prisma.month.create({ data: { householdId: household.id, year: 2026, month: 12 } });
    const fix = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Fixkosten", position: 0 } });
    const rate = await prisma.entry.create({
      data: {
        monthId: month.id,
        section: Section.EXPENSE,
        columnId: fix.id,
        label: "Jobcenter",
        amount: new Prisma.Decimal(50),
        installmentCount: 6,
        installmentFromYear: 2026,
        installmentFromMonth: 10,
      },
    });
    await monthly(household.id, "Netflix International B.V.", "-13.99");
    await monthly(household.id, "Vonovia SE", "-850.00", { purpose: "Miete Wohnung 12" });
    await monthly(household.id, "Bundesagentur fuer Arbeit", "-50.00", { entryId: rate.id });

    const list = await loadSubscriptionList(household.id, TODAY);
    expect(list.shown.map((s) => s.name)).toEqual(["Netflix International B.V."]);
    expect(list.excluded.map((x) => x.reason).sort()).toEqual(["installment", "rent"]);
  });

  it("hides, shows again and adds own subscriptions", async () => {
    const household = await setup();
    await monthly(household.id, "Netflix International B.V.", "-13.99");
    const [netflix] = (await loadSubscriptionList(household.id, TODAY)).shown;

    expect(await setSubscriptionHidden(netflix.key, true)).toBe(true);
    let list = await loadSubscriptionList(household.id, TODAY);
    expect(list.shown).toEqual([]);
    expect(list.hidden.map((s) => s.key)).toEqual([netflix.key]);

    expect(await createOwnSubscription({ name: "Fitnessstudio", cents: 2990, cadence: "monthly", anchor: "2026-11-01" })).toBe(true);
    list = await loadSubscriptionList(household.id, TODAY);
    expect(list.shown.map((s) => [s.name, s.source, s.next])).toEqual([["Fitnessstudio", "own", "2027-01-01"]]);

    const id = list.shown[0].key.slice("own:".length);
    expect(await editOwnSubscription(id, { name: "McFit", cents: 1990, cadence: "yearly", anchor: "2027-03-01" })).toBe(true);
    expect(await setSubscriptionHidden(netflix.key, false)).toBe(true);
    list = await loadSubscriptionList(household.id, TODAY);
    expect(list.shown.map((s) => [s.name, s.monthlyCents])).toEqual([
      ["Netflix International B.V.", 1399],
      ["McFit", 166],
    ]);

    expect(await removeOwnSubscription(id)).toBe(true);
    expect((await loadSubscriptionList(household.id, TODAY)).shown).toHaveLength(1);
  });

  it("refuses a viewer and another household's subscription", async () => {
    const other = await setup();
    await createOwnSubscription({ name: "Gym", cents: 2990, cadence: "monthly", anchor: "2026-11-01" });
    const [gym] = (await loadSubscriptionList(other.id, TODAY)).shown;
    const gymId = gym.key.slice("own:".length);

    const user = await prisma.user.create({ data: { name: "b", email: "b@example.invalid", passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, householdId: other.id, role: "VIEWER" } });
    await prisma.user.update({ where: { id: user.id }, data: { activeHouseholdId: other.id } });
    session.userId = user.id;
    expect(await setSubscriptionHidden("netflix", true)).toBe(false);
    expect(await createOwnSubscription({ name: "X", cents: 100, cadence: "monthly", anchor: "2026-12-01" })).toBe(false);
    expect(await removeOwnSubscription(gymId)).toBe(false);

    // An editor of another household can't touch it either.
    const stranger = await prisma.user.create({ data: { name: "c", email: "c@example.invalid", passwordHash: "x" } });
    const own = await prisma.household.create({
      data: { name: "C", memberships: { create: [{ userId: stranger.id, role: "OWNER" }] } },
    });
    await prisma.user.update({ where: { id: stranger.id }, data: { activeHouseholdId: own.id } });
    session.userId = stranger.id;
    expect(await removeOwnSubscription(gymId)).toBe(false);
    expect(await prisma.ownSubscription.count()).toBe(1);
    expect(await prisma.hiddenSubscription.count()).toBe(0);
  });
});
