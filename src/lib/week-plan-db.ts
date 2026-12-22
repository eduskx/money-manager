// Database side of week-plan.ts: the week plans of a month's categories.

import { Section, type Prisma, type PrismaClient } from "@prisma/client";

import type { YearMonth } from "@/lib/entry-match";
import { weekPlan, type WeekPlan } from "@/lib/week-plan";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Week plans by column id, for the categories with a weekly Richtwert. Only
 * for the running month of a household with bookings: past weeks are told
 * from coming ones by `today`. Callers pass a month they have verified.
 * Counts the same bookings as `loadMonthActuals`.
 */
export async function loadWeekPlans(
  db: Db,
  monthId: string,
  month: YearMonth,
  today: string,
): Promise<Record<string, WeekPlan>> {
  const columns = await db.expenseColumn.findMany({
    where: { monthId, budgetLimit: { not: null }, estimateWeekly: { gt: 0 } },
    select: { id: true, estimateWeekly: true },
  });
  if (columns.length === 0) return {};

  const days = await db.transaction.groupBy({
    by: ["columnId", "bookingDate"],
    where: {
      monthId,
      columnId: { in: columns.map((c) => c.id) },
      section: Section.EXPENSE,
      ignored: false,
      currency: "EUR",
    },
    _sum: { amount: true },
  });
  return Object.fromEntries(
    columns.map((c) => {
      const bookings = days
        .filter((d) => d.columnId === c.id)
        .map((d) => ({ date: d.bookingDate.toISOString().slice(0, 10), amount: -Number(d._sum.amount ?? 0) }));
      return [c.id, weekPlan(Number(c.estimateWeekly), bookings, month, today)];
    }),
  );
}
