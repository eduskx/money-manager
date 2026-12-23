// "Neu > Aus Umsätzen" in the Monatsgrundlage against a real database: what
// it offers, what it copies, that bookings stay untouched, roles.
// All data is synthetic.

import { Prisma, type HouseholdRole } from "@prisma/client";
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

import { addTemplateEntriesFrom } from "@/lib/category-transaction-actions";
import { prisma } from "@/lib/prisma";
import { loadTemplatePickerRows } from "@/lib/template-bookings";
import { resetDatabase } from "@/test/db";

let seq = 0;

const user = (name: string) =>
  prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });

function booking(month: number, day: number, amount: number, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) {
  return prisma.transaction.create({
    data: {
      householdId: home.id,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(Date.UTC(2026, month - 1, day)),
      amount: new Prisma.Decimal(amount),
      counterparty: "Netflix International B.V.",
      purpose: "NETFLIX.COM",
      ...extra,
    },
  });
}

const NOW = new Date("2026-12-23T10:00:00Z");

let anna: { id: string };
let vera: { id: string };
let home: { id: string };
let template: string;
let fix: string;
let food: string;

const inFix = () => ({ kind: "column", columnId: fix }) as const;
const INCOME = { kind: "section", section: "INCOME" } as const;
const entries = () => prisma.entry.findMany({ where: { monthId: template }, orderBy: { position: "asc" } });

beforeEach(async () => {
  await resetDatabase();
  anna = await user("anna");
  vera = await user("vera");
  home = await prisma.household.create({
    data: {
      name: "Wir",
      memberships: {
        create: ([[anna.id, "OWNER"], [vera.id, "VIEWER"]] as [string, HouseholdRole][]).map(([userId, role]) => ({
          userId,
          role,
        })),
      },
    },
  });
  await prisma.user.updateMany({ where: { id: { in: [anna.id, vera.id] } }, data: { activeHouseholdId: home.id } });
  const month = await prisma.month.create({
    data: {
      householdId: home.id,
      isTemplate: true,
      columns: {
        create: [
          { name: "Fixkosten", position: 0, fixed: true },
          { name: "Lebensmittel", position: 1, budgetLimit: 300 },
        ],
      },
    },
    include: { columns: { orderBy: { position: "asc" } } },
  });
  template = month.id;
  [fix, food] = month.columns.map((c) => c.id);
  session.userId = anna.id;
});

describe("loadTemplatePickerRows", () => {
  it("offers three months of money out, seen from last month", async () => {
    await booking(9, 30, -13.99);
    const oct = await booking(10, 1, -13.99);
    const nov = await booking(11, 1, -13.99);
    const dec = await booking(12, 1, -13.99);
    await booking(12, 2, 2400, { counterparty: "Arbeit GmbH", purpose: "Gehalt" });

    const rows = await loadTemplatePickerRows(home.id, inFix(), NOW);
    expect(new Map(rows?.map((r) => [r.id, r.monthOffset]))).toEqual(new Map([[oct.id, -1], [nov.id, 0], [dec.id, 1]]));
    expect((await loadTemplatePickerRows(home.id, INCOME, NOW))?.map((r) => r.amount)).toEqual([2400]);
  });

  it("leaves out ignored bookings and what the category already plans", async () => {
    await booking(12, 1, -13.99, { ignored: true });
    await booking(12, 3, -45, { counterparty: "Musikschule Nord", purpose: "Beitrag" });
    await booking(12, 4, -8.9);
    await prisma.entry.create({
      data: { monthId: template, section: "EXPENSE", columnId: fix, label: "Musikschule Nord", amount: 45 },
    });
    expect((await loadTemplatePickerRows(home.id, inFix(), NOW))?.map((r) => r.amount)).toEqual([-8.9]);
  });

  it("leaves out a booking that pays the same entry under another name", async () => {
    const dec = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 12 } });
    const strom = { section: "EXPENSE", label: "Strom", amount: 62 } as const;
    await prisma.entry.create({ data: { ...strom, monthId: template, columnId: fix } });
    const paid = await prisma.entry.create({ data: { ...strom, monthId: dec.id } });
    await booking(12, 2, -62, { counterparty: "Stadtwerke Nord", purpose: "Abschlag", entryId: paid.id });
    expect(await loadTemplatePickerRows(home.id, inFix(), NOW)).toEqual([]);
  });

  it("refuses a Richtwert category and another household's one", async () => {
    expect(await loadTemplatePickerRows(home.id, { kind: "column", columnId: food }, NOW)).toBeNull();
    const other = await prisma.household.create({ data: { name: "Fremd" } });
    expect(await loadTemplatePickerRows(other.id, inFix(), NOW)).toBeNull();
  });
});

describe("addTemplateEntriesFrom", () => {
  it("copies name and amount once per charge and leaves the bookings alone", async () => {
    const nov = await booking(11, 1, -13.99);
    const dec = await booking(12, 1, -13.99);
    const music = await booking(12, 3, -45, { counterparty: "Musikschule Nord", purpose: "Beitrag" });
    const before = await prisma.transaction.findMany({ orderBy: { id: "asc" } });

    expect(await addTemplateEntriesFrom([nov.id, dec.id, music.id], inFix())).toBe(2);
    const made = await entries();
    expect(made.map((e) => [Number(e.amount), e.columnId])).toEqual([[45, fix], [13.99, fix]]);
    expect(made[1].matchKey).not.toBeNull();
    expect(await prisma.transaction.findMany({ orderBy: { id: "asc" } })).toEqual(before);
  });

  it("does not learn a merchant that mostly costs something else", async () => {
    const shop = { counterparty: "AMAZON EU S.A R.L.", purpose: "Bestellung" };
    const chosen = await booking(12, 1, -20, shop);
    for (const [day, amount] of [[2, -99], [3, -7], [4, -250]]) await booking(12, day, amount, shop);
    await addTemplateEntriesFrom([chosen.id], inFix());
    const [entry] = await entries();
    expect(entry.matchKey).toBeNull();
    expect(entry.label).toMatch(/Fixbetrag$/);
  });

  it("adds income", async () => {
    const pay = await booking(12, 1, 2400, { counterparty: "Arbeit GmbH", purpose: "Gehalt" });
    expect(await addTemplateEntriesFrom([pay.id], INCOME)).toBe(1);
    expect((await entries())[0]).toMatchObject({ section: "INCOME", columnId: null });
  });

  it("is a no-op for viewers, foreign bookings and the wrong direction", async () => {
    const out = await booking(12, 1, -13.99);
    const other = await prisma.household.create({ data: { name: "Fremd" } });
    const foreign = await booking(12, 1, -13.99, { householdId: other.id });
    expect(await addTemplateEntriesFrom([foreign.id], inFix())).toBe(0);
    expect(await addTemplateEntriesFrom([out.id], INCOME)).toBe(0);
    session.userId = vera.id;
    expect(await addTemplateEntriesFrom([out.id], inFix())).toBe(0);
    expect(await entries()).toHaveLength(0);
  });
});
