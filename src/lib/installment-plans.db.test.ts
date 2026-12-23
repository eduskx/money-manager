// The household's Raten against a real database: one Rate, and the running
// month, later months and the Monatsgrundlage follow it. Synthetic data.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import * as actions from "@/lib/installment-actions";
import {
  assignToInstallment,
  createInstallment,
  deleteInstallment,
  loadInstallmentDetail,
  loadInstallments,
  payOffInstallment,
  tidyBasis,
  updateInstallment,
  type InstallmentInput,
} from "@/lib/installment-plans";
import { createMonth, loadMonthView, totalsOfView } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const NOW = new Date("2026-12-23T12:00:00Z");
let anna: string;
let home: string;
let seq = 0;

const newUser = async (name: string) =>
  (await prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } })).id;

/** A month (null = the Monatsgrundlage) with Fixkosten, "Raten" and a Richtwert category. */
async function month(at: { year: number; month: number } | null, householdId = home) {
  const row = await prisma.month.create({
    data: {
      householdId,
      isTemplate: at === null,
      ...at,
      columns: {
        create: [
          { name: "Fixkosten", position: 0, fixed: true },
          { name: "Raten", position: 1 },
          { name: "Essen", position: 2, budgetLimit: 300 },
        ],
      },
    },
    include: { columns: { orderBy: { position: "asc" } } },
  });
  const [fix, raten, essen] = row.columns.map((c) => c.id);
  return { id: row.id, fix, raten, essen };
}
type Month = Awaited<ReturnType<typeof month>>;

const entriesOf = (m: Month) =>
  prisma.entry.findMany({ where: { monthId: m.id }, orderBy: { position: "asc" } });
const amounts = async (m: Month) => (await entriesOf(m)).map((e) => [e.label, Number(e.amount)]);

const phone = (columnId: string, over: Partial<InstallmentInput> = {}): InstallmentInput => ({
  label: "Handy",
  cents: 2000,
  count: 4,
  first: { year: 2026, month: 11 },
  dueDay: 15,
  columnId,
  ...over,
});

async function create(input: InstallmentInput) {
  const result = await createInstallment(home, input, NOW);
  if (!result.ok) throw new Error(result.reason);
  return result.id;
}

const booking = (date: string, amount: number, counterparty = "Muster Handy GmbH") =>
  prisma.transaction.create({
    data: {
      householdId: home,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
    },
  });

let basis: Month;
let nov: Month;
let dec: Month;
let jan: Month;
let mar: Month;

beforeEach(async () => {
  await resetDatabase();
  anna = await newUser("anna");
  home = (await prisma.household.create({ data: { name: "Wir", memberships: { create: { userId: anna, role: "OWNER" } } } })).id;
  session.userId = anna;
  basis = await month(null);
  nov = await month({ year: 2026, month: 11 });
  dec = await month({ year: 2026, month: 12 });
  jan = await month({ year: 2027, month: 1 });
  mar = await month({ year: 2027, month: 3 });
});

describe("a Rate", () => {
  it("reaches the running month, later ones until the last, and the Monatsgrundlage", async () => {
    await create(phone(dec.raten));
    for (const m of [basis, dec, jan]) expect(await amounts(m)).toEqual([["Handy", 20]]);
    expect(await amounts(nov)).toEqual([]); // past
    expect(await amounts(mar)).toEqual([]); // after the last one in February
  });

  it("counts in the Monatsgrundlage while it runs or starts next month, then removes itself", async () => {
    const id = await create(phone(dec.fix, { count: 2, first: { year: 2027, month: 1 } }));
    // 300 is the Richtwert category.
    const total = async (now: string) => totalsOfView(await loadMonthView(basis.id, new Date(now))).ausgaben - 300;
    expect(await total("2026-11-30T12:00:00Z")).toBe(0);
    expect(await total("2026-12-23T12:00:00Z")).toBe(20);
    expect(await total("2027-02-28T12:00:00Z")).toBe(20);
    expect(await total("2027-03-01T12:00:00Z")).toBe(0);

    await tidyBasis(home, new Date("2027-02-28T12:00:00Z"));
    expect(await entriesOf(basis)).toHaveLength(1);
    await tidyBasis(home, new Date("2027-03-01T12:00:00Z"));
    expect(await entriesOf(basis)).toHaveLength(0);
    // The Rate itself stays as paid off, and so do its months.
    expect(await loadInstallments(home, new Date("2027-03-01T12:00:00Z"))).toMatchObject([{ id, state: "done", remaining: 0 }]);
    expect(await entriesOf(jan)).toHaveLength(1);
  });

  it("fills a new month even when the Monatsgrundlage lost it", async () => {
    const id = await create(phone(dec.fix));
    await prisma.entry.deleteMany({ where: { monthId: basis.id } });
    await prisma.entry.create({ data: { monthId: basis.id, section: Section.INCOME, label: "Gehalt", amount: 2000 } });
    const feb = await createMonth({ householdId: home, userId: anna }, 2027, 2);
    expect(await prisma.entry.findMany({ where: { monthId: feb.id, section: "EXPENSE" } })).toMatchObject([
      { label: "Handy", installmentId: id },
    ]);
    const apr = await createMonth({ householdId: home, userId: anna }, 2027, 4);
    expect(await prisma.entry.count({ where: { monthId: apr.id, section: "EXPENSE" } })).toBe(0);
  });

  it("comes back into a Monatsgrundlage that lacks it", async () => {
    await create(phone(dec.fix));
    await prisma.entry.deleteMany({ where: { monthId: basis.id } });
    await tidyBasis(home, NOW);
    await tidyBasis(home, NOW);
    expect(await amounts(basis)).toEqual([["Handy", 20]]);
  });

  it("changes everywhere from the running month on, past months keep their amount", async () => {
    const id = await create(phone(dec.raten));
    const past = await booking("2026-11-15", -20);
    expect(await assignToInstallment(home, past.id, id)).toEqual({ ok: true, id });
    expect(await amounts(nov)).toEqual([["Handy", 20]]);

    await updateInstallment(home, id, { label: "iPhone", cents: 2500, dueDay: 20 }, NOW);
    for (const m of [basis, dec, jan]) expect(await amounts(m)).toEqual([["iPhone", 25]]);
    expect(await amounts(nov)).toEqual([["Handy", 20]]);
    expect((await entriesOf(jan))[0]).toMatchObject({ dueDay: 20, installmentId: id });
  });

  it("grows and shrinks with its number of installments", async () => {
    const id = await create(phone(dec.raten));
    await updateInstallment(home, id, { count: 6 }, NOW);
    expect(await amounts(mar)).toEqual([["Handy", 20]]);
    // December is the last one, and paid.
    expect(await payOffInstallment(home, id, NOW)).toEqual({ ok: true, id });
    expect(await loadInstallments(home, NOW)).toMatchObject([{ count: 2, done: 2, remaining: 0 }]);
    expect(await payOffInstallment(home, id, NOW)).toEqual({ ok: false, reason: "not-due" });
    expect(await amounts(jan)).toEqual([]);
    expect(await amounts(mar)).toEqual([]);
    expect(await amounts(dec)).toEqual([["Handy", 20]]);
  });

  it("moves to another category with the booking that pays it", async () => {
    const id = await create(phone(dec.raten));
    const paid = await booking("2026-12-15", -20);
    await assignToInstallment(home, paid.id, id);
    expect(await updateInstallment(home, id, { columnId: basis.fix }, NOW)).toMatchObject({ ok: true });
    for (const m of [basis, dec, jan]) expect(await entriesOf(m)).toMatchObject([{ columnId: m.fix }]);
    const [entry] = await entriesOf(dec);
    expect(await prisma.transaction.findUnique({ where: { id: paid.id } })).toMatchObject({ columnId: dec.fix, entryId: entry.id });
    expect(await updateInstallment(home, id, { columnId: dec.essen }, NOW)).toEqual({ ok: false, reason: "estimate-category" });
  });

  it("is deleted from the running month on; bookings and past months stay", async () => {
    const id = await create(phone(dec.raten));
    const past = await booking("2026-11-15", -20);
    const paid = await booking("2026-12-15", -20);
    await assignToInstallment(home, past.id, id);
    await assignToInstallment(home, paid.id, id);
    expect(await deleteInstallment(home, id, NOW)).toBe(true);
    for (const m of [basis, dec, jan]) expect(await entriesOf(m)).toEqual([]);
    expect(await entriesOf(nov)).toMatchObject([{ label: "Handy", installmentCount: null, installmentId: null }]);
    expect(await prisma.transaction.findUnique({ where: { id: paid.id } })).toMatchObject({ monthId: dec.id, columnId: dec.raten });
    expect(await loadInstallments(home, NOW)).toEqual([]);
  });

  it("refuses a name that is taken, also on a double tap", async () => {
    const results = await Promise.all([createInstallment(home, phone(dec.fix), NOW), createInstallment(home, phone(dec.fix), NOW)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: "name-taken" });
    const sofa = await create(phone(dec.fix, { label: "Sofa" }));
    expect(await updateInstallment(home, sofa, { label: "handy" }, NOW)).toEqual({ ok: false, reason: "name-taken" });
  });
});

describe("payments", () => {
  it("count down once this month's installment is paid", async () => {
    const id = await create(phone(dec.fix));
    expect(await loadInstallments(home, NOW)).toMatchObject([{ number: 2, paid: false, done: 1, remaining: 60, payments: 0 }]);
    const paid = await booking("2026-12-15", -20);
    await assignToInstallment(home, paid.id, id);
    const detail = await loadInstallmentDetail(home, id, NOW);
    expect(detail).toMatchObject({ paid: true, done: 2, remaining: 40, payments: 1, columnId: dec.fix });
    expect(detail?.bookings).toMatchObject([{ id: paid.id, date: "2026-12-15", amount: -20 }]);
    expect(detail?.columns.map((c) => c.name)).toEqual(["Fixkosten", "Raten"]);
    // The next one is recognised without help.
    const next = await booking("2027-01-15", -20);
    await updateInstallment(home, id, { dueDay: 16 }, NOW);
    expect((await prisma.transaction.findUnique({ where: { id: next.id } }))?.monthId).toBe(jan.id);
  });

  it("can't be assigned outside the Rate's months", async () => {
    const id = await create(phone(dec.fix));
    const late = await booking("2027-03-02", -20);
    expect(await assignToInstallment(home, late.id, id)).toEqual({ ok: false, reason: "not-due" });
  });
});

describe("access", () => {
  it("keeps viewers from writing and other households out", async () => {
    const id = await create(phone(dec.fix));
    const vera = await newUser("vera");
    await prisma.membership.create({ data: { userId: vera, householdId: home, role: "VIEWER" } });
    session.userId = vera;
    expect(await actions.updateInstallment(id, { cents: 1 })).toEqual({ ok: false, reason: "forbidden" });
    expect(await actions.deleteInstallment(id)).toEqual({ ok: false, reason: "forbidden" });
    expect(await actions.payOffInstallment(id)).toEqual({ ok: false, reason: "forbidden" });
    expect(await actions.createInstallment(phone(dec.fix, { label: "X" }))).toEqual({ ok: false, reason: "forbidden" });

    const otto = await newUser("otto");
    const other = (await prisma.household.create({ data: { name: "Otto", memberships: { create: { userId: otto, role: "OWNER" } } } })).id;
    const mine = await month({ year: 2026, month: 12 }, other);
    session.userId = otto;
    expect(await actions.loadInstallmentDetail(id)).toBeNull();
    expect(await actions.updateInstallment(id, { cents: 1 })).toEqual({ ok: false, reason: "not-found" });
    expect(await actions.deleteInstallment(id)).toMatchObject({ ok: false });
    const foreign = await booking("2026-12-15", -20);
    expect(await actions.assignToInstallment(foreign.id, id)).toEqual({ ok: false, reason: "not-found" });
    session.userId = anna;
    expect(await actions.createInstallment(phone(mine.fix, { label: "X" }))).toEqual({ ok: false, reason: "no-category" });
    expect(await actions.updateInstallment(id, { count: 0 })).toEqual({ ok: false, reason: "invalid" });
    expect(Number((await prisma.installmentPlan.findUniqueOrThrow({ where: { id } })).amount)).toBe(20);
  });
});
