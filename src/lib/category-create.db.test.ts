// "Neue Kategorie" (T4) against a real database. Synthetic data.

import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({ auth: async () => (session.userId ? { user: { id: session.userId } } : null) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { createCategory } from "@/lib/category-create-actions";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const base = { emoji: null, estimate: null, everyMonth: true } as const;
let ids: { nov: string; dec: string; feb: string; template: string };

const columnsOf = (monthId: string) =>
  prisma.expenseColumn.findMany({ where: { monthId }, orderBy: { position: "asc" } });

beforeEach(async () => {
  await resetDatabase();
  const anna = await prisma.user.create({ data: { name: "anna", email: "anna@example.invalid", passwordHash: "x" } });
  const home = await prisma.household.create({
    data: { name: "Wir", memberships: { create: [{ userId: anna.id, role: "OWNER" }] } },
  });
  session.userId = anna.id;
  const month = async (at: { year: number; month: number } | null) =>
    (
      await prisma.month.create({
        data: {
          householdId: home.id,
          isTemplate: at === null,
          ...at,
          columns: { create: [{ name: "Fixkosten", position: 0, fixed: true }] },
        },
      })
    ).id;
  ids = {
    nov: await month({ year: 2026, month: 11 }),
    dec: await month({ year: 2026, month: 12 }),
    feb: await month({ year: 2027, month: 2 }),
    template: await month(null),
  };
});

describe("createCategory", () => {
  it("adds it to the month, later months and the Monatsgrundlage, never to earlier ones", async () => {
    const result = await createCategory({
      ...base,
      monthId: ids.dec,
      name: "  Essen gehen ",
      emoji: "🍕",
      estimate: { amount: 28, per: "week" },
    });
    expect(result).toEqual({ ok: true });
    expect(await columnsOf(ids.nov)).toHaveLength(1);
    const [, dec] = await columnsOf(ids.dec);
    expect(dec).toMatchObject({ name: "Essen gehen", emoji: "🍕", position: 1 });
    // 28 € per week: 31 days in December, 28 in February.
    expect(Number(dec.budgetLimit)).toBe(124);
    expect(Number((await columnsOf(ids.feb))[1].budgetLimit)).toBe(112);
    expect(Number((await columnsOf(ids.template))[1].estimateWeekly)).toBe(28);
  });

  it("stays in this month when asked to", async () => {
    await createCategory({ ...base, monthId: ids.dec, name: "Umzug", everyMonth: false });
    expect(await columnsOf(ids.dec)).toHaveLength(2);
    expect(await columnsOf(ids.feb)).toHaveLength(1);
    expect(await columnsOf(ids.template)).toHaveLength(1);
  });

  it("keeps an empty Richtwert a Richtwert", async () => {
    await createCategory({ ...base, monthId: ids.dec, name: "Luxus", estimate: { amount: 0, per: "month" } });
    const [, luxus] = await columnsOf(ids.dec);
    expect(Number(luxus.budgetLimit)).toBe(0);
    expect(luxus.budgetLimit).not.toBeNull();
    expect(luxus.estimateWeekly).toBeNull();
  });

  it("refuses a name the month has already, also on a double tap", async () => {
    const twice = await Promise.all([
      createCategory({ ...base, monthId: ids.dec, name: "Auto" }),
      createCategory({ ...base, monthId: ids.dec, name: "auto" }),
    ]);
    expect(twice.filter((r) => r.ok)).toHaveLength(1);
    expect(twice).toContainEqual({ ok: false, reason: "name-taken" });
    expect(await columnsOf(ids.dec)).toHaveLength(2);
  });

  it("refuses bad input", async () => {
    expect(await createCategory({ ...base, monthId: ids.dec, name: " " })).toEqual({ ok: false, reason: "invalid" });
    expect(await createCategory({ ...base, monthId: ids.dec, name: "A", emoji: "abc" })).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});
