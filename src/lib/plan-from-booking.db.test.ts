// Turning a booking into a plan entry (T2) against a real database: entry,
// rhythm, link, learned merchant, later months, authorization. Synthetic data.

import { Prisma, Section, type HouseholdRole } from "@prisma/client";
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

import { loadMonthView } from "@/lib/month";
import { createPlanFromBooking, loadPlanSuggestionList } from "@/lib/plan-from-booking-actions";
import { loadPlanSuggestions, type PlanFromBookingInput } from "@/lib/plan-from-booking";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let anna: string;
let home: string;
let seq = 0;

const newUser = async (name: string) =>
  (await prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } })).id;
const newHousehold = async (userId: string, role: HouseholdRole) =>
  (await prisma.household.create({ data: { name: "Wir", memberships: { create: { userId, role } } } })).id;

/** A month (null = the Monatsgrundlage) with "Raten" and the Richtwert category "Essen". */
async function month(year: number, m: number | null, householdId = home) {
  const row = await prisma.month.create({
    data: m === null ? { householdId, isTemplate: true } : { householdId, year, month: m },
  });
  const raten = await prisma.expenseColumn.create({ data: { monthId: row.id, name: "Raten", position: 0 } });
  const essen = await prisma.expenseColumn.create({
    data: { monthId: row.id, name: "Essen", position: 1, budgetLimit: 300 },
  });
  return { id: row.id, raten: raten.id, essen: essen.id };
}

type Place = { id: string; raten: string };

async function tx(date: string, amount: number, counterparty: string, place?: Place, purpose: string | null = null) {
  return prisma.transaction.create({
    data: {
      householdId: home,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      purpose,
      ...(place ? { monthId: place.id, section: Section.EXPENSE, columnId: place.raten } : {}),
    },
  });
}

const addEntry = (place: Place, label: string, amount: number) =>
  prisma.entry.create({
    data: { monthId: place.id, columnId: place.raten, section: Section.EXPENSE, label, amount },
  });
const entriesOf = (place: Place) => prisma.entry.findMany({ where: { columnId: place.raten }, orderBy: { position: "asc" } });
const booking = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });

const sixRates = (transactionId: string, over: Partial<PlanFromBookingInput> = {}): PlanFromBookingInput => ({
  transactionId,
  dueDay: 15,
  schedule: { kind: "installment", count: 6, first: { year: 2026, month: 11 } },
  ...over,
});

beforeEach(async () => {
  await resetDatabase();
  anna = await newUser("anna");
  home = await newHousehold(anna, "OWNER");
  session.userId = anna;
});

describe("createPlanFromBooking", () => {
  it("creates an installment, links the booking and carries it on until the last one", async () => {
    const template = await month(0, null);
    const nov = await month(2026, 11);
    const dec = await month(2026, 12);
    const apr = await month(2027, 4);
    const may = await month(2027, 5);
    const pay = await tx("2026-12-15", -50, "Muster Handy GmbH", dec);

    const result = await createPlanFromBooking(sixRates(pay.id, { label: "Handy" }));
    expect(result).toMatchObject({ ok: true, created: true, laterMonths: 1, recognises: true });

    const rate = {
      label: "Handy",
      dueDay: 15,
      matchKey: "muster handy",
      installmentCount: 6,
      installmentFromYear: 2026,
      installmentFromMonth: 11,
      repeatMonths: null,
    };
    const [entry] = await entriesOf(dec);
    expect(entry).toMatchObject(rate);
    expect(await entriesOf(apr)).toMatchObject([rate]);
    expect(await entriesOf(template)).toMatchObject([rate]);
    expect(await entriesOf(nov)).toEqual([]);
    expect(await entriesOf(may)).toEqual([]);
    expect(await booking(pay.id)).toMatchObject({ entryId: entry.id, entryManual: true });
    const view = await loadMonthView(dec.id);
    expect(view.columns[0].entries).toMatchObject([{ label: "Handy", amount: 50, paid: 50 }]);
  });

  it("places an inbox booking, and the next one finds its entry by itself", async () => {
    const dec = await month(2026, 12);
    const jan = await month(2027, 1);
    const pay = await tx("2026-12-15", -50, "Muster Handy GmbH");
    expect(await createPlanFromBooking(sixRates(pay.id))).toEqual({ ok: false, reason: "no-category" });
    // Only a category of the booking's own month.
    expect(await createPlanFromBooking(sixRates(pay.id, { columnId: jan.raten }))).toEqual({
      ok: false,
      reason: "no-category",
    });
    const next = await tx("2027-01-15", -50, "Muster Handy GmbH");
    expect(await createPlanFromBooking(sixRates(pay.id, { columnId: dec.raten }))).toMatchObject({ ok: true });
    expect(await booking(pay.id)).toMatchObject({ monthId: dec.id, section: "EXPENSE", columnId: dec.raten });
    const [janEntry] = await entriesOf(jan);
    expect(await booking(next.id)).toMatchObject({ monthId: jan.id, entryId: janEntry.id });
  });

  it("uses the linked entry and keeps its name; a new amount follows only where it was the same", async () => {
    const dec = await month(2026, 12);
    const jan = await month(2027, 1);
    const feb = await month(2027, 2);
    const entry = await addEntry(dec, "Sofa", 40);
    await addEntry(jan, "sofa", 40);
    await addEntry(feb, "Sofa", 99);
    const pay = await tx("2026-12-15", -50, "Muster Moebel", dec);
    await prisma.transaction.update({ where: { id: pay.id }, data: { entryId: entry.id } });

    const result = await createPlanFromBooking(
      sixRates(pay.id, { cents: 5000, schedule: { kind: "repeat", every: 3 }, dueDay: null }),
    );
    expect(result).toMatchObject({ ok: true, entryId: entry.id, created: false, laterMonths: 2 });
    const amounts = async (p: Place) => (await entriesOf(p)).map((e) => [Number(e.amount), e.repeatMonths, e.dueMonth]);
    expect(await amounts(dec)).toEqual([[50, 3, 12]]);
    expect(await amounts(jan)).toEqual([[50, 3, 12]]);
    expect(await amounts(feb)).toEqual([[99, 3, 12]]);
  });

  it("adopts an open entry of that name, but never one another booking pays", async () => {
    const dec = await month(2026, 12);
    const open = await addEntry(dec, "Handy", 50);
    const first = await tx("2026-12-10", -50, "Muster Handy", dec);
    expect(await createPlanFromBooking(sixRates(first.id, { label: "handy" }))).toMatchObject({
      ok: true,
      entryId: open.id,
      created: false,
    });
    const second = await tx("2026-12-12", -20, "Anderer Laden", dec);
    expect(await createPlanFromBooking(sixRates(second.id, { label: "Handy" }))).toEqual({
      ok: false,
      reason: "name-taken",
    });
    expect(await entriesOf(dec)).toHaveLength(1);
  });

  it("does not learn a merchant that sells everything", async () => {
    const dec = await month(2026, 12);
    const rate = await tx("2026-12-15", -50, "Amazon", dec);
    await tx("2026-12-01", -12.99, "Amazon");
    await tx("2026-12-02", -240, "Amazon");
    expect(await createPlanFromBooking(sixRates(rate.id))).toMatchObject({ ok: true, recognises: false });
    expect(await entriesOf(dec)).toMatchObject([{ label: "Amazon Rate", matchKey: null }]);
    expect(await prisma.transaction.count({ where: { monthId: null } })).toBe(2);
  });

  it("creates one entry on a double tap", async () => {
    const dec = await month(2026, 12);
    const pay = await tx("2026-12-15", -50, "Muster Handy", dec);
    const results = await Promise.all([createPlanFromBooking(sixRates(pay.id)), createPlanFromBooking(sixRates(pay.id))]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await entriesOf(dec)).toHaveLength(1);
  });

  it("refuses what would not count or makes no sense", async () => {
    const dec = await month(2026, 12);
    const pay = await tx("2026-12-15", -50, "Muster Handy", dec);
    const income = await tx("2026-12-15", 50, "Muster Handy", dec);
    expect(await createPlanFromBooking(sixRates(income.id))).toEqual({ ok: false, reason: "not-found" });
    expect(await createPlanFromBooking(sixRates(pay.id, { columnId: dec.essen }))).toEqual({
      ok: false,
      reason: "estimate-category",
    });
    const later = { kind: "installment", count: 6, first: { year: 2027, month: 1 } } as const;
    expect(await createPlanFromBooking(sixRates(pay.id, { schedule: later }))).toEqual({ ok: false, reason: "not-due" });
    expect(await createPlanFromBooking(sixRates(pay.id, { dueDay: 32 }))).toEqual({ ok: false, reason: "invalid" });
    expect(await createPlanFromBooking(sixRates(pay.id, { label: "  " }))).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.entry.count()).toBe(0);
    expect(await booking(pay.id)).toMatchObject({ entryId: null, columnId: dec.raten });
  });

  it("keeps viewers and other households out", async () => {
    const dec = await month(2026, 12);
    const pay = await tx("2026-12-15", -50, "Muster Handy", dec);

    const vera = await newUser("vera");
    await prisma.membership.create({ data: { userId: vera, householdId: home, role: "VIEWER" } });
    session.userId = vera;
    expect(await createPlanFromBooking(sixRates(pay.id))).toEqual({ ok: false, reason: "forbidden" });
    expect(await loadPlanSuggestionList()).toEqual([]);

    const otto = await newUser("otto");
    const other = await newHousehold(otto, "OWNER");
    const foreign = await month(2026, 12, other);
    session.userId = otto;
    expect(await createPlanFromBooking(sixRates(pay.id))).toEqual({ ok: false, reason: "not-found" });

    session.userId = anna;
    expect(await createPlanFromBooking(sixRates(pay.id, { columnId: foreign.raten }))).toEqual({
      ok: false,
      reason: "no-category",
    });
    expect(await prisma.entry.count()).toBe(0);
  });
});

describe("loadPlanSuggestions", () => {
  const now = new Date("2026-12-21T12:00:00Z");

  it("suggests a steady charge until it is in the plan", async () => {
    const dec = await month(2026, 12);
    // Before the first plan month: ignored, but proof of the rhythm.
    for (const date of ["2026-10-05", "2026-11-05"]) {
      const old = await tx(date, -80, "Muster Energie AG");
      await prisma.transaction.update({ where: { id: old.id }, data: { ignored: true, autoReason: "BEFORE_PLAN" } });
    }
    const pay = await tx("2026-12-05", -80, "Muster Energie AG", dec);
    const [suggestion, ...rest] = await loadPlanSuggestions(home, now);
    expect(rest).toEqual([]);
    expect(suggestion).toMatchObject({ kind: "fixed", transactionId: pay.id, columnId: dec.raten, dueDay: 5, bookings: 3 });

    expect(
      await createPlanFromBooking({
        transactionId: suggestion.transactionId,
        dueDay: suggestion.dueDay,
        schedule: { kind: "repeat", every: suggestion.repeatMonths },
      }),
    ).toMatchObject({ ok: true, created: true });
    expect(await loadPlanSuggestions(home, now)).toEqual([]);
  });

  it("offers a new installment once the old one at the merchant is paid off", async () => {
    const jun = await month(2026, 6);
    const dec = await month(2026, 12);
    const old = await prisma.entry.create({
      data: {
        monthId: jun.id, columnId: jun.raten, section: Section.EXPENSE, label: "Altes Handy", amount: 30,
        installmentCount: 2, installmentFromYear: 2026, installmentFromMonth: 5,
      },
    });
    const paid = await tx("2026-06-15", -30, "Muster Handy", jun);
    await prisma.transaction.update({ where: { id: paid.id }, data: { entryId: old.id } });
    await tx("2026-12-15", -50, "Muster Handy", dec, "Rate 1 von 6");
    expect(await loadPlanSuggestions(home, now)).toMatchObject([{ kind: "installment", cents: 5000 }]);
  });
});
