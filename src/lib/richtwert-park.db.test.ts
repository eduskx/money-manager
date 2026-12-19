// A Richtwert survives "Feste Beträge" and back (S3, Edu 2026-12-19) and
// own merchant names reach every place that shows a merchant, against a
// real database. Synthetic data.

import { Section, TransactionSource } from "@prisma/client";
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

import { setColumnLimit } from "@/lib/actions";
import { loadSpendRows } from "@/lib/analytics-db";
import { loadColumnInsights } from "@/lib/estimate-actions";
import { createMonth, loadMonthView, totalsOfView } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

let anna: { id: string };
let home: { id: string };

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

async function decWithEssen() {
  const month = await prisma.month.create({ data: { householdId: home.id, year: 2026, month: 12 } });
  const column = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Einkäufe", position: 1 } });
  await prisma.entry.create({
    data: { monthId: month.id, section: Section.EXPENSE, columnId: column.id, label: "Woche 1", amount: 100 },
  });
  return { month, column };
}

const columnOf = (id: string) => prisma.expenseColumn.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDatabase();
  anna = await prisma.user.create({ data: { name: "anna", email: "anna@example.invalid", passwordHash: "x" } });
  home = await prisma.household.create({
    data: { name: "Wir", memberships: { create: [{ userId: anna.id, role: "OWNER" }] } },
  });
  session.userId = anna.id;
});

describe("Richtwert kept across the mode switch", () => {
  it("parks the Richtwert under Feste Beträge and brings it back", async () => {
    const { month, column } = await decWithEssen();
    await setColumnLimit(form({ id: column.id, limit: "400", period: "month" }));

    await setColumnLimit(form({ id: column.id, mode: "sum" }));
    let row = await columnOf(column.id);
    expect(row.budgetLimit).toBeNull();
    expect(Number(row.parkedLimit)).toBe(400);
    // Only the active mode counts: the entries are the plan now.
    expect(totalsOfView(await loadMonthView(month.id)).ausgaben).toBe(100);

    await setColumnLimit(form({ id: column.id, mode: "limit" }));
    row = await columnOf(column.id);
    expect(Number(row.budgetLimit)).toBe(400);
    expect(row.parkedLimit).toBeNull();
    expect(totalsOfView(await loadMonthView(month.id)).ausgaben).toBe(400);
  });

  it("keeps a weekly Richtwert weekly and its auto switch", async () => {
    const { column } = await decWithEssen();
    await setColumnLimit(form({ id: column.id, limit: "90", period: "week" }));
    await setColumnLimit(form({ id: column.id, auto: "1" }));
    await setColumnLimit(form({ id: column.id, mode: "sum" }));
    await setColumnLimit(form({ id: column.id, mode: "limit" }));
    const row = await columnOf(column.id);
    expect(Number(row.estimateWeekly)).toBe(90);
    expect(Number(row.budgetLimit)).toBe(398.57); // 90 × 31 / 7
    expect(row.estimateAuto).toBe(true);
  });

  it("forgets it only when removed by hand", async () => {
    const { column } = await decWithEssen();
    await setColumnLimit(form({ id: column.id, limit: "400" }));
    await setColumnLimit(form({ id: column.id, limit: "" }));
    await setColumnLimit(form({ id: column.id, mode: "sum" }));
    await setColumnLimit(form({ id: column.id, mode: "limit" }));
    const row = await columnOf(column.id);
    expect(row.budgetLimit).toBeNull();
    expect(row.parkedLimit).toBeNull();
  });

  it("copies a parked Richtwert into the next month, still parked", async () => {
    const { column } = await decWithEssen();
    await setColumnLimit(form({ id: column.id, limit: "90", period: "week" }));
    await setColumnLimit(form({ id: column.id, mode: "sum" }));
    const feb = await createMonth({ householdId: home.id, userId: anna.id }, 2027, 2);
    const copy = await prisma.expenseColumn.findFirstOrThrow({ where: { monthId: feb.id, name: "Einkäufe" } });
    expect(copy.budgetLimit).toBeNull();
    expect(Number(copy.parkedWeekly)).toBe(90);
    expect(Number(copy.parkedLimit)).toBe(360); // 90 × 28 / 7
  });
});

describe("own merchant names everywhere", () => {
  it("reach Verlauf, the Richtwert sheet and the entry's Erkannt an", async () => {
    const { month, column } = await decWithEssen();
    await prisma.merchantName.create({ data: { householdId: home.id, key: "rewe", name: "Rewe" } });
    await prisma.categoryRule.create({
      data: { householdId: home.id, key: "rewe", label: "REWE SAGT DANKE", section: Section.EXPENSE, columnName: "Einkäufe" },
    });
    await prisma.entry.updateMany({ where: { monthId: month.id }, data: { matchKey: "rewe" } });
    await prisma.transaction.create({
      data: {
        householdId: home.id,
        source: TransactionSource.MANUAL,
        externalId: "t1",
        bookingDate: new Date("2026-12-05T00:00:00Z"),
        amount: -42,
        counterparty: "REWE SAGT DANKE 4711",
        monthId: month.id,
        section: Section.EXPENSE,
        columnId: column.id,
      },
    });

    const rows = await loadSpendRows(home.id, "2026-12-18", { year: 2026, month: 12 });
    expect(rows.map((r) => r.merchant)).toEqual(["Rewe"]);
    expect((await loadColumnInsights(column.id))?.merchants).toEqual(["Rewe"]);
    const view = await loadMonthView(month.id);
    expect(view.columns[0].entries[0]).toMatchObject({ matchKey: "rewe", matchName: "Rewe" });
  });
});
