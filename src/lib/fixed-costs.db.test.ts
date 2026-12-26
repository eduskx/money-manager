// Fixkosten due every 3, 6 or 12 months (R3, Edu's pick A) against a real
// database: they count only in their due month (view, totals, carry chain,
// linking), "Wie oft?" spreads to later months and the Standardplan, and the
// locked category can't become a Richtwert or be deleted. Synthetic data.

import { Prisma, Section, type HouseholdRole } from "@prisma/client";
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

import { deleteExpenseColumn, setColumnLimit, setEntryRecurrence } from "@/lib/actions";
import { linkEntries } from "@/lib/entry-links";
import { createMonth, getOrCreateTemplate, loadMonthView, monthKey, totalsOfView } from "@/lib/month";
import { loadMonthChain } from "@/lib/month-chain";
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
let home: { id: string };

async function month(year: number, m: number) {
  const row = await prisma.month.create({ data: { householdId: home.id, year, month: m } });
  const fix = await prisma.expenseColumn.create({ data: { monthId: row.id, name: "Fixkosten", position: 0, fixed: true } });
  await prisma.entry.create({ data: { monthId: row.id, section: Section.INCOME, label: "Gehalt", amount: 2000 } });
  await prisma.entry.create({
    data: { monthId: row.id, section: Section.EXPENSE, columnId: fix.id, label: "Miete", amount: 800 },
  });
  const kfz = await prisma.entry.create({
    data: { monthId: row.id, section: Section.EXPENSE, columnId: fix.id, label: "Kfz", amount: 480 },
  });
  return { month: row, fix, kfz };
}

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;
  anna = await user("anna");
  vera = await user("vera");
  home = await household([
    [anna.id, "OWNER"],
    [vera.id, "VIEWER"],
  ]);
});

describe("Fixkosten due every N months", () => {
  it("count only in their due month, in later months too and in the chain", async () => {
    const feb = await month(2027, 2);
    const mar = await month(2027, 3);
    const template = await getOrCreateTemplate({ householdId: home.id, userId: anna.id });
    const tFix = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: template.id } });
    await prisma.entry.create({
      data: { monthId: template.id, section: Section.EXPENSE, columnId: tFix.id, label: "kfz", amount: 480 },
    });

    session.userId = anna.id;
    await setEntryRecurrence(form({ id: feb.kfz.id, repeat: "12", month: "3", day: "1" }));

    const febView = await loadMonthView(feb.month.id);
    expect(febView.columns[0].entries.map((e) => e.label)).toEqual(["Miete"]);
    expect(febView.columns[0].notDue).toMatchObject([{ label: "Kfz", amount: 480, repeatMonths: 12, dueMonth: 3 }]);
    expect(totalsOfView(febView).ausgaben).toBe(800);

    // Spread to the later month and the Standardplan (case-insensitive label).
    const marView = await loadMonthView(mar.month.id);
    expect(marView.columns[0].entries.map((e) => [e.label, e.dueDay])).toEqual([
      ["Miete", null],
      ["Kfz", 1],
    ]);
    expect(totalsOfView(marView).ausgaben).toBe(1280);
    const tView = await loadMonthView(template.id);
    expect(tView.columns[0].notDue.map((e) => e.label)).toEqual(["kfz"]);

    const chain = await loadMonthChain(home.id, true, new Date("2027-01-15T12:00:00Z"));
    expect(chain.get(monthKey(2027, 2))?.restbetrag).toBe(1200);
    expect(chain.get(monthKey(2027, 3))?.restbetrag).toBe(1200 + 2000 - 1280);
  });

  it("back to monthly counts it again; a booking links only where it is due", async () => {
    const feb = await month(2027, 2);
    session.userId = anna.id;
    await setEntryRecurrence(form({ id: feb.kfz.id, repeat: "12", month: "3", day: "" }));

    await prisma.transaction.create({
      data: {
        householdId: home.id,
        source: "BANK_SYNC",
        externalId: "t1",
        bookingDate: new Date("2027-02-10T00:00:00Z"),
        amount: new Prisma.Decimal(-480),
        counterparty: "Kfz Versicherung AG",
        monthId: feb.month.id,
        section: "EXPENSE",
        columnId: feb.fix.id,
      },
    });
    await linkEntries(prisma, home.id);
    expect((await prisma.transaction.findFirstOrThrow()).entryId).toBeNull();

    await setEntryRecurrence(form({ id: feb.kfz.id, repeat: "1", month: "3", day: "" }));
    const view = await loadMonthView(feb.month.id);
    expect(view.columns[0].notDue).toEqual([]);
    expect(view.columns[0].entries.find((e) => e.label === "Kfz")).toMatchObject({ repeatMonths: null, paid: 480 });
  });

  it("keeps the locked category fixed and refuses viewers", async () => {
    const feb = await month(2027, 2);
    session.userId = vera.id;
    await setEntryRecurrence(form({ id: feb.kfz.id, repeat: "12", month: "3", day: "" }));
    expect((await prisma.entry.findUniqueOrThrow({ where: { id: feb.kfz.id } })).repeatMonths).toBeNull();

    session.userId = anna.id;
    await setColumnLimit(form({ id: feb.fix.id, limit: "300" }));
    await deleteExpenseColumn(form({ id: feb.fix.id }));
    const fix = await prisma.expenseColumn.findUniqueOrThrow({ where: { id: feb.fix.id } });
    expect(fix.budgetLimit).toBeNull();
  });

  it("spreads only within the same category", async () => {
    const feb = await month(2027, 2);
    const essen = await prisma.expenseColumn.create({ data: { monthId: feb.month.id, name: "Essen", position: 1 } });
    const other = await prisma.entry.create({
      data: { monthId: feb.month.id, section: Section.EXPENSE, columnId: essen.id, label: "Kfz", amount: 5 },
    });
    session.userId = anna.id;
    await setEntryRecurrence(form({ id: feb.kfz.id, repeat: "12", month: "3", day: "" }));
    expect((await prisma.entry.findUniqueOrThrow({ where: { id: other.id } })).repeatMonths).toBeNull();
  });
});

// Installments (P7): "Als Rate" on an entry of any fixed-amount category.
describe("installments", () => {
  async function rateMonth(year: number, m: number) {
    const row = await prisma.month.create({ data: { householdId: home.id, year, month: m } });
    const raten = await prisma.expenseColumn.create({ data: { monthId: row.id, name: "Raten", position: 0 } });
    await prisma.entry.create({ data: { monthId: row.id, section: Section.INCOME, label: "Gehalt", amount: 2000 } });
    const rate = await prisma.entry.create({
      data: { monthId: row.id, section: Section.EXPENSE, columnId: raten.id, label: "Jobcenter", amount: 50 },
    });
    return { month: row, rate };
  }
  const rate = (id: string, n: string) =>
    form({ id, repeat: "1", month: "", day: "15", installments: n, fromYear: "2026", fromMonth: "12" });

  it("count from the first to the last month, in later months and the chain", async () => {
    const dec = await rateMonth(2026, 12);
    const may = await rateMonth(2027, 5);
    const jun = await rateMonth(2027, 6);
    session.userId = anna.id;
    await setEntryRecurrence(rate(dec.rate.id, "6"));

    const later = await prisma.entry.findUniqueOrThrow({ where: { id: may.rate.id } });
    expect(later).toMatchObject({ installmentCount: 6, installmentFromYear: 2026, installmentFromMonth: 12, dueDay: 15 });

    const mayView = await loadMonthView(may.month.id);
    expect(mayView.columns[0].entries.map((e) => e.label)).toEqual(["Jobcenter"]);
    const junView = await loadMonthView(jun.month.id);
    expect(junView.columns[0].entries).toEqual([]);
    expect(junView.columns[0].notDue).toEqual([]); // gone after the last one
    expect(totalsOfView(junView).ausgaben).toBe(0);

    const chain = await loadMonthChain(home.id, true);
    expect(chain.get(monthKey(2027, 5))?.ausgaben).toBe(50);
    expect(chain.get(monthKey(2027, 6))?.ausgaben).toBe(0);
  });

  it("stop being copied into new months after the last installment", async () => {
    const dec = await rateMonth(2026, 12);
    session.userId = anna.id;
    await setEntryRecurrence(rate(dec.rate.id, "2"));
    const scope = { householdId: home.id, userId: anna.id };
    const jan = await createMonth(scope, 2027, 1);
    const feb = await createMonth(scope, 2027, 2);
    expect(await prisma.entry.count({ where: { monthId: jan.id, label: "Jobcenter" } })).toBe(1);
    expect(await prisma.entry.count({ where: { monthId: feb.id, label: "Jobcenter" } })).toBe(0);
  });

  it("become one Rate that also reaches months and the Monatsgrundlage without the entry", async () => {
    const dec = await rateMonth(2026, 12);
    const template = await prisma.month.create({ data: { householdId: home.id, isTemplate: true } });
    await prisma.expenseColumn.create({ data: { monthId: template.id, name: "Raten", position: 0 } });
    session.userId = anna.id;
    await setEntryRecurrence(rate(dec.rate.id, "6"));
    const plan = await prisma.installmentPlan.findFirstOrThrow();
    expect(plan).toMatchObject({ label: "Jobcenter", count: 6, fromYear: 2026, fromMonth: 12, columnName: "Raten" });
    const copies = await prisma.entry.findMany({ where: { label: "Jobcenter" }, select: { monthId: true, installmentId: true } });
    expect(copies.map((c) => c.monthId).sort()).toEqual([dec.month.id, template.id].sort());
    expect(copies.every((c) => c.installmentId === plan.id)).toBe(true);
  });

  it("are only changed in their own sheet from then on", async () => {
    const dec = await rateMonth(2026, 12);
    session.userId = anna.id;
    await setEntryRecurrence(rate(dec.rate.id, "6"));
    await setEntryRecurrence(form({ id: dec.rate.id, repeat: "1", month: "", day: "" }));
    expect(await prisma.entry.findUniqueOrThrow({ where: { id: dec.rate.id } })).toMatchObject({ installmentCount: 6 });
  });
});
