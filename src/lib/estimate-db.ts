// Database side of the Richtwerte (see estimate.ts): the weekly spending of a
// category and the automatic Richtwert.

import { Prisma, Section, type PrismaClient } from "@prisma/client";

import { berlinToday } from "@/lib/entry-pill";
import {
  AVERAGE_DAYS_IN_MONTH,
  daysInMonth,
  historyFrom,
  learnedEstimate,
  weeklyHistory,
  weeksOf,
  type WeeklyHistory,
} from "@/lib/estimate";

type Db = PrismaClient | Prisma.TransactionClient;

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * Expenses per category name since the history window starts, plus the day
 * of each name's first booking ever. Columns are per month, so a category
 * is followed across months by its name (like the rules).
 */
async function loadSpendByName(db: Db, householdId: string, names: string[], today: string) {
  const keys = new Set(names.map(nameKey));
  const where = {
    householdId,
    ignored: false,
    currency: "EUR",
    section: Section.EXPENSE,
    column: { name: { in: names, mode: "insensitive" as const } },
  };
  const [rows, firsts] = await Promise.all([
    db.transaction.findMany({
      where: { ...where, bookingDate: { gte: new Date(`${historyFrom(today)}T00:00:00Z`) } },
      select: { bookingDate: true, amount: true, column: { select: { name: true } } },
    }),
    db.transaction.groupBy({
      by: ["columnId"],
      where,
      _min: { bookingDate: true },
    }),
  ]);
  const firstColumnIds = firsts.flatMap((f) => (f.columnId ? [f.columnId] : []));
  const columns = await db.expenseColumn.findMany({
    where: { id: { in: firstColumnIds } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(columns.map((c) => [c.id, nameKey(c.name)]));

  const byName = new Map<string, { date: string; amount: number }[]>();
  for (const key of keys) byName.set(key, []);
  for (const f of firsts) {
    const key = f.columnId ? nameOf.get(f.columnId) : undefined;
    if (!key || !f._min.bookingDate) continue;
    // A zero-amount marker: makes weeklyHistory count weeks from the first
    // booking even when that booking lies before the window.
    byName.get(key)?.push({ date: f._min.bookingDate.toISOString().slice(0, 10), amount: 0 });
  }
  for (const r of rows) {
    if (!r.column) continue;
    byName.get(nameKey(r.column.name))?.push({
      date: r.bookingDate.toISOString().slice(0, 10),
      amount: -Number(r.amount),
    });
  }
  return byName;
}

/** Weekly spending of one category (by name), for the Richtwert sheet. */
export async function loadWeeklyHistory(
  db: Db,
  householdId: string,
  columnName: string,
  now: Date = new Date(),
): Promise<WeeklyHistory> {
  const today = berlinToday(now);
  const byName = await loadSpendByName(db, householdId, [columnName], today);
  return weeklyHistory(byName.get(nameKey(columnName)) ?? [], today);
}

/**
 * Sets every automatic Richtwert of the household to the average of its
 * category's last complete weeks: in the running month, later months and
 * the Standardplan. Past months keep their plan (they are history). With
 * too little history a Richtwert stays as typed. Returns how many columns
 * changed.
 */
export async function refreshAutoEstimates(db: Db, householdId: string, now: Date = new Date()): Promise<number> {
  const today = berlinToday(now);
  const [year, month] = today.split("-").map(Number);
  const columns = await db.expenseColumn.findMany({
    where: {
      estimateAuto: true,
      budgetLimit: { not: null },
      month: {
        householdId,
        OR: [{ isTemplate: true }, { year: { gt: year } }, { year, month: { gte: month } }],
      },
    },
    select: {
      id: true,
      name: true,
      budgetLimit: true,
      estimateWeekly: true,
      month: { select: { year: true, month: true } },
    },
  });
  if (columns.length === 0) return 0;

  const byName = await loadSpendByName(db, householdId, [...new Set(columns.map((c) => c.name))], today);
  let changed = 0;
  for (const c of columns) {
    const { average } = weeklyHistory(byName.get(nameKey(c.name)) ?? [], today);
    if (average === null) continue;
    const days =
      c.month.year !== null && c.month.month !== null ? daysInMonth(c.month.year, c.month.month) : AVERAGE_DAYS_IN_MONTH;
    const next = learnedEstimate(
      { budgetLimit: Number(c.budgetLimit), estimateWeekly: c.estimateWeekly === null ? null : Number(c.estimateWeekly) },
      average,
      { days, weeks: weeksOf(c.month) },
    );
    const same =
      Number(c.budgetLimit) === next.budgetLimit &&
      (c.estimateWeekly === null ? null : Number(c.estimateWeekly)) === next.estimateWeekly;
    if (same) continue;
    await db.expenseColumn.update({
      where: { id: c.id },
      data: {
        budgetLimit: new Prisma.Decimal(next.budgetLimit.toFixed(2)),
        estimateWeekly: next.estimateWeekly === null ? null : new Prisma.Decimal(next.estimateWeekly.toFixed(2)),
      },
    });
    changed++;
  }
  return changed;
}
