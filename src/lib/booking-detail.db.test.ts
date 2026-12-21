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

import { deleteManualBooking, forgetBookingRule, loadBookingDetail } from "@/lib/booking-detail-actions";
import { renameTransaction, takeOutTransaction } from "@/lib/category-transaction-actions";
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
