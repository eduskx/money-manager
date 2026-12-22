// What the category sheet's links say before a tap (T5): how many bookings
// the category has in all months, and its average in Verlauf. Callers pass a
// householdId they have verified.

import { buildCategoryDetail, categoryKey, DEFAULT_RANGE } from "@/lib/analytics";
import { loadPlanCategories, loadSpendRows } from "@/lib/analytics-db";
import { berlinToday } from "@/lib/entry-pill";
import { prisma } from "@/lib/prisma";
import { countTransactions } from "@/lib/transaction-search";

export type CategoryLinkInfo = {
  /** What "Alle Umsätze" lists for the category. */
  count: number;
  /** Average per month, the same number Verlauf shows; null = too few bookings. */
  average: number | null;
};

/** Null when the column is not in one of the household's real months. */
export async function loadCategoryLinkInfo(
  householdId: string,
  columnId: string,
  now = new Date(),
): Promise<CategoryLinkInfo | null> {
  const column = await prisma.expenseColumn.findFirst({
    where: { id: columnId, month: { householdId, isTemplate: false } },
    select: { name: true, month: { select: { year: true, month: true } } },
  });
  if (!column?.month.year || !column.month.month) return null;
  const selected = { year: column.month.year, month: column.month.month };
  const today = berlinToday(now);
  const key = categoryKey(column.name);
  const [count, rows, plan] = await Promise.all([
    countTransactions(householdId, { type: "all", category: key, months: null }),
    loadSpendRows(householdId, today, selected),
    loadPlanCategories(householdId, selected),
  ]);
  const info = plan.find((c) => categoryKey(c.name) === key);
  if (!info) return { count, average: null };
  return { count, average: buildCategoryDetail("monate", rows, info, today, selected, DEFAULT_RANGE).average };
}
