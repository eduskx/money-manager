// The booking detail sheet (T1) against a real database: what it shows, the
// rule switch, deleting typed bookings, and who may. All data is synthetic.

import type { Prisma } from "@prisma/client";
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

import { deleteManualBooking, forgetBookingRule, loadBookingDetail, stopRepeating } from "@/lib/booking-detail-actions";
import { renameTransaction, takeOutTransaction } from "@/lib/category-transaction-actions";
import { createInstallment, createPlanFromBooking } from "@/lib/plan-from-booking-actions";
import { prisma } from "@/lib/prisma";
import { assignTransaction } from "@/lib/transaction-actions";
import { resetDatabase } from "@/test/db";

let seq = 0;
let anna: { id: string };
let vera: { id: string };
let home: { id: string };
let nov: string;
let dec: string;
let decFood: string;

const user = (name: string) =>
  prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

const booking = (extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) =>
  prisma.transaction.create({
    data: {
      householdId: home.id,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(Date.UTC(2026, 11, 7)),
      amount: -24.17,
      counterparty: "REWE Markt GmbH",
      purpose: "REWE SAGT DANKE 0000",
      ...extra,
    },
  });

const month = (n: number, columns: string[]) =>
  prisma.month.create({
    data: {
      householdId: home.id,
      year: 2026,
      month: n,
      columns: { create: columns.map((name, position) => ({ name, position })) },
    },
    include: { columns: { orderBy: { position: "asc" } } },
  });

beforeEach(async () => {
  await resetDatabase();
  anna = await user("anna");
  vera = await user("vera");
  home = await prisma.household.create({
    data: {
      name: "Wir",
      memberships: { create: [{ userId: anna.id, role: "OWNER" }, { userId: vera.id, role: "VIEWER" }] },
    },
  });
  await prisma.user.updateMany({ where: { id: { in: [anna.id, vera.id] } }, data: { activeHouseholdId: home.id } });
  await month(8, ["Lebensmittel"]);
  nov = (await month(11, ["Lebensmittel"])).id;
  const december = await month(12, ["Lebensmittel", "Luxus"]);
  dec = december.id;
  decFood = december.columns[0].id;
  session.userId = anna.id;
});

const placed = () => ({ monthId: dec, section: "EXPENSE" as const, columnId: decFood });

describe("loadBookingDetail", () => {
  it("shows an open booking with the month it would count for", async () => {
    const t = await booking();
    expect(await loadBookingDetail(t.id)).toMatchObject({
      place: null,
      month: { year: 2026, month: 12 },
      canLearn: true,
      always: false,
      part: false,
      merchantPage: { key: "rewe", count: 1 },
    });
  });

  it("offers only months near the booking that have a plan", async () => {
    const t = await booking(placed());
    const detail = await loadBookingDetail(t.id);
    expect(detail?.months.map((m) => m.month)).toEqual([11, 12]);
    expect(detail?.place).toEqual({ kind: "column", columnId: decFood });
  });

  it("carries the own title and the entry it pays", async () => {
    const entry = await prisma.entry.create({
      data: { monthId: dec, section: "EXPENSE", columnId: decFood, label: "Rewe", amount: 100 },
    });
    const t = await booking({ ...placed(), entryId: entry.id });
    await renameTransaction(t.id, "Wocheneinkauf");
    expect(await loadBookingDetail(t.id)).toMatchObject({ customTitle: "Wocheneinkauf", entryLabel: "Rewe" });
  });

  it("is null for a stranger's booking, readable for a viewer", async () => {
    const t = await booking();
    session.userId = vera.id;
    expect(await loadBookingDetail(t.id)).not.toBeNull();
    session.userId = (await user("mallory")).id;
    expect(await loadBookingDetail(t.id)).toBeNull();
  });
});

describe("Immer so zuordnen", () => {
  it("is on once a rule points here, and off again", async () => {
    const t = await booking();
    await assignTransaction({ transactionId: t.id, choice: { kind: "column", columnId: decFood } });
    expect((await loadBookingDetail(t.id))?.always).toBe(true);
    expect(await forgetBookingRule(t.id)).toBe(true);
    expect((await loadBookingDetail(t.id))?.always).toBe(false);
    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.columnId).toBe(decFood);
  });

  it("leaves a rule alone that points somewhere else", async () => {
    await prisma.categoryRule.create({
      data: { householdId: home.id, key: "rewe", label: "REWE", section: "EXPENSE", columnName: "Luxus" },
    });
    const t = await booking(placed());
    expect((await loadBookingDetail(t.id))?.always).toBe(false);
    expect(await forgetBookingRule(t.id)).toBe(false);
    expect(await prisma.categoryRule.count()).toBe(1);
  });
});

describe("moving and removing", () => {
  it("moves to another month without learning a rule", async () => {
    const t = await booking(placed());
    const result = await assignTransaction({
      transactionId: t.id,
      choice: { kind: "section", section: "RUECKLAGE" },
      month: { year: 2026, month: 11 },
      learn: false,
    });
    expect(result.ok).toBe(true);
    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: t.id } });
    expect([after.monthId, after.section]).toEqual([nov, "RUECKLAGE"]);
    expect(await prisma.categoryRule.count()).toBe(0);
  });

  it("takes an ignored booking back and forgets the ignore rule", async () => {
    const t = await booking();
    await assignTransaction({ transactionId: t.id, choice: { kind: "ignore" } });
    expect(await loadBookingDetail(t.id)).toMatchObject({ place: { kind: "ignore" }, always: true });
    expect(await takeOutTransaction(t.id, true)).toBe(true);
    expect(await loadBookingDetail(t.id)).toMatchObject({ place: null });
    expect(await prisma.categoryRule.count()).toBe(0);
  });

  it("deletes a typed booking, never one from the bank", async () => {
    const bank = await booking(placed());
    const typed = await booking({ ...placed(), source: "MANUAL" });
    expect(await deleteManualBooking(bank.id)).toBe(false);
    session.userId = vera.id;
    expect(await deleteManualBooking(typed.id)).toBe(false);
    session.userId = anna.id;
    expect(await deleteManualBooking(typed.id)).toBe(true);
    expect((await prisma.transaction.findMany()).map((t) => t.id)).toEqual([bank.id]);
  });
});

describe("Wiederholt sich", () => {
  const rent = { counterparty: "Muster Amt", purpose: "Aktenzeichen 0000", amount: -50 };

  it("finds the earlier payments, turns the booking into an installment and stops it again", async () => {
    await booking({ ...rent, bookingDate: new Date(Date.UTC(2026, 9, 15)) });
    await booking({ ...rent, bookingDate: new Date(Date.UTC(2026, 10, 15)) });
    const t = await booking({ ...rent, ...placed(), bookingDate: new Date(Date.UTC(2026, 11, 15)) });
    expect(await loadBookingDetail(t.id)).toMatchObject({
      repeat: null,
      canRepeat: true,
      rateHint: { first: { year: 2026, month: 10 }, count: null, earlier: 2 },
    });

    const result = await createPlanFromBooking({
      transactionId: t.id,
      dueDay: 15,
      schedule: { kind: "installment", count: 10, first: { year: 2026, month: 10 } },
    });
    expect(result.ok).toBe(true);
    expect((await loadBookingDetail(t.id))?.repeat).toEqual({
      every: 1,
      installment: { count: 10, first: { year: 2026, month: 10 } },
      dueDay: 15,
    });

    session.userId = vera.id;
    expect(await stopRepeating(t.id)).toBe(false);
    session.userId = anna.id;
    expect(await stopRepeating(t.id)).toBe(true);
    expect(await prisma.entry.count()).toBe(0);
    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: t.id } });
    expect([after.columnId, after.entryId]).toEqual([decFood, null]);
  });

  it("stops it in later months and the Monatsgrundlage, not in earlier months", async () => {
    const january = await prisma.month.create({
      data: { householdId: home.id, year: 2027, month: 1, columns: { create: { name: "Lebensmittel" } } },
      include: { columns: true },
    });
    const template = await prisma.month.create({
      data: { householdId: home.id, isTemplate: true, columns: { create: { name: "Lebensmittel" } } },
      include: { columns: true },
    });
    const november = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: nov } });
    const add = (monthId: string, columnId: string) =>
      prisma.entry.create({ data: { monthId, columnId, section: "EXPENSE", label: "Amt", amount: 50 } });
    const earlier = await add(nov, november.id);
    await add(january.id, january.columns[0].id);
    await add(template.id, template.columns[0].id);
    const entry = await add(dec, decFood);
    const t = await booking({ ...rent, ...placed(), entryId: entry.id });

    expect(await stopRepeating(t.id)).toBe(true);
    expect((await prisma.entry.findMany()).map((e) => e.id)).toEqual([earlier.id]);
  });

  it("does not offer it for income", async () => {
    const t = await booking({ amount: 50 });
    expect((await loadBookingDetail(t.id))?.canRepeat).toBe(false);
  });
});

describe("createInstallment", () => {
  const phone = () => ({ columnId: decFood, label: "Handy", cents: 2000, count: 12, number: 10 });

  it("adds an installment that began earlier", async () => {
    expect(await createInstallment(phone())).toEqual({ ok: true });
    const entries = await prisma.entry.findMany();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      label: "Handy",
      installmentCount: 12,
      installmentFromYear: 2026,
      installmentFromMonth: 3,
    });
    expect(await createInstallment(phone())).toEqual({ ok: false, reason: "name-taken" });
  });

  it("refuses a Richtwert category, viewers and strangers", async () => {
    session.userId = vera.id;
    expect(await createInstallment(phone())).toEqual({ ok: false, reason: "forbidden" });
    session.userId = (await user("mallory")).id;
    expect(await createInstallment(phone())).toEqual({ ok: false, reason: "no-category" });
    session.userId = anna.id;
    await prisma.expenseColumn.update({ where: { id: decFood }, data: { budgetLimit: 300 } });
    expect(await createInstallment(phone())).toEqual({ ok: false, reason: "estimate-category" });
  });
});
