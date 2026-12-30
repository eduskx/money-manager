// Database side of the carry-over chain (pure math: computeChain in month.ts).

import { Prisma, Section } from "@prisma/client";

import { budgetStartOf } from "@/lib/budget-start";
import { berlinToday } from "@/lib/entry-pill";
import {
  berlinYearMonth,
  computeChain,
  isClosedMonth,
  limitsOf,
  monthKey,
  type ChainActuals,
  type MonthComputation,
} from "@/lib/month";
import { leftOfMonth, loadMonthMoney } from "@/lib/month-money";
import { prisma } from "@/lib/prisma";
import { countsIn } from "@/lib/recurrence";

/** Keys of all existing months, for the month chip: no amounts needed there. */
export async function loadMonthKeys(householdId: string): Promise<string[]> {
  const months = await prisma.month.findMany({
    where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
    select: { year: true, month: true },
  });
  return months.map((m) => monthKey(m.year as number, m.month as number));
}

/**
 * Lädt alle echten Monate eines Haushalts und liefert die durchgerechnete
 * Kette. In der Seite danach: `chain.get(monthKey(year, month))`.
 */
export async function loadMonthChain(
  householdId: string,
  carryOver = true,
  now: Date = new Date(),
): Promise<Map<string, MonthComputation>> {
  const [months, household] = await Promise.all([
    prisma.month.findMany({
      where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
      include: {
        entries: true,
        columns: { where: { budgetLimit: { not: null } }, select: { id: true, budgetLimit: true } },
      },
    }),
    prisma.household.findUnique({
      where: { id: householdId },
      select: { startYear: true, startMonth: true, openingBalance: true },
    }),
  ]);
  const running = berlinYearMonth(now);
  const current = months.find((m) => m.year === running.year && m.month === running.month);
  const [actuals, money] = await Promise.all([
    loadClosedActuals(
      householdId,
      months.filter((m) => isClosedMonth(m.year as number, m.month as number, now)).map((m) => m.id),
    ),
    current ? loadMonthMoney(householdId, current.id, running.year, running.month, berlinToday(now)) : null,
  ]);

  return computeChain(
    months.map((m) => ({
      year: m.year as number,
      month: m.month as number,
      // Fixed costs not due this month count 0 (Edu's pick A, 2026-12-19).
      entries: m.entries
        .filter((e) => e.section !== Section.EXPENSE || countsIn(e, { year: m.year as number, month: m.month as number }))
        .map((e) => ({
          section: e.section,
          amount: Number(e.amount),
          columnId: e.columnId,
        })),
      limits: limitsOf(
        m.columns.map((c) => ({ id: c.id, budgetLimit: c.budgetLimit === null ? null : Number(c.budgetLimit) })),
      ),
      actuals: actuals.get(m.id) ?? null,
      left: money?.active && m.id === current?.id ? (carry) => leftOfMonth(money, carry).passesOn : null,
      carryOverride: m.carryOverride === null ? null : Number(m.carryOverride),
    })),
    carryOver,
    household ? budgetStartOf(household) : null,
  );
}

/**
 * Actuals of the given months, but only for months with bank data (at
 * least one assigned CSV or bank-sync booking): a month someone only
 * planned, or filled with a few "+" entries, keeps its plan rest.
 * Same rules as loadMonthActuals (EUR only, expenses need a column).
 */
async function loadClosedActuals(
  householdId: string,
  monthIds: string[],
): Promise<Map<string, ChainActuals>> {
  if (monthIds.length === 0) return new Map();
  const assigned = {
    householdId,
    monthId: { in: monthIds },
    ignored: false,
    currency: "EUR",
    OR: [{ section: { in: [Section.INCOME, Section.RUECKLAGE] } }, { section: Section.EXPENSE, columnId: { not: null } }],
  } satisfies Prisma.TransactionWhereInput;
  const [sums, imported] = await Promise.all([
    prisma.transaction.groupBy({ by: ["monthId", "section"], where: assigned, _sum: { amount: true } }),
    prisma.transaction.groupBy({ by: ["monthId"], where: { ...assigned, source: { not: "MANUAL" } } }),
  ]);
  const withBank = new Set(imported.map((r) => r.monthId));
  const result = new Map<string, ChainActuals>();
  for (const row of sums) {
    if (!row.monthId || !row.section || !withBank.has(row.monthId)) continue;
    const a = result.get(row.monthId) ?? { income: 0, expenses: 0, ruecklagen: 0 };
    const signed = Number(row._sum.amount ?? 0);
    // Income counts as booked, spending as −amount (a refund lowers it).
    if (row.section === Section.INCOME) a.income += signed;
    else if (row.section === Section.RUECKLAGE) a.ruecklagen -= signed;
    else a.expenses -= signed;
    result.set(row.monthId, a);
  }
  return result;
}
