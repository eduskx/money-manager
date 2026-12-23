// Database side of the spending history (see analytics.ts).

import { Section } from "@prisma/client";

import { categoryKey, HISTORY_MONTHS, HISTORY_WEEKS, type CategoryInfo, type SpendRow } from "@/lib/analytics";
import { FIXED_EMOJI } from "@/lib/emoji";
import { weekStart } from "@/lib/estimate";
import { prisma } from "@/lib/prisma";
import { loadMerchantNames } from "@/lib/merchant-names";
import { displayName, merchantKey, merchantNameKey } from "@/lib/transaction-rules";

/**
 * Expense bookings the history views can show for `selected`: they count
 * for one of the last `HISTORY_MONTHS` (the longest range), or were booked in one of the last weeks.
 * Ignored rows (PayPal's bank leg, split originals, own accounts) and
 * foreign currencies stay out, like in the month's actuals.
 */
export async function loadSpendRows(
  householdId: string,
  today: string,
  selected: { year: number; month: number },
): Promise<SpendRow[]> {
  const index = selected.year * 12 + selected.month - 1 - (HISTORY_MONTHS - 1);
  const firstMonth = { year: Math.floor(index / 12), month: (index % 12) + 1 };
  const weekFrom = new Date(`${weekStart(today)}T00:00:00Z`);
  weekFrom.setUTCDate(weekFrom.getUTCDate() - 7 * (HISTORY_WEEKS - 1));

  const [rows, names] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        householdId,
        ignored: false,
        currency: "EUR",
        section: Section.EXPENSE,
        columnId: { not: null },
        OR: [
          { bookingDate: { gte: weekFrom } },
          {
            month: {
              isTemplate: false,
              OR: [
                { year: { gt: firstMonth.year } },
                { year: firstMonth.year, month: { gte: firstMonth.month } },
              ],
            },
          },
        ],
      },
      select: {
        bookingDate: true,
        amount: true,
        counterparty: true,
        purpose: true,
        column: { select: { name: true, fixed: true } },
        month: { select: { year: true, month: true } },
      },
    }),
    loadMerchantNames(householdId),
  ]);

  return rows.flatMap((r) => {
    if (!r.column || !r.month || r.month.year === null || r.month.month === null) return [];
    const nameKey = merchantNameKey(r.counterparty, r.purpose);
    return [
      {
        date: r.bookingDate.toISOString().slice(0, 10),
        year: r.month.year,
        month: r.month.month,
        category: r.column.name,
        amount: -Number(r.amount),
        // The household's own merchant name wins (display only).
        merchant: (nameKey ? names.get(nameKey) : undefined) ?? displayName(r.counterparty, r.purpose),
        merchantKey: merchantKey(r.counterparty, r.purpose),
        merchantPage: nameKey,
        fixed: r.column.fixed,
      },
    ];
  });
}

/**
 * The categories of the plan, in its order: the selected month's, else the
 * latest earlier month that has any (a month not created yet).
 */
export async function loadPlanCategories(
  householdId: string,
  selected: { year: number; month: number },
): Promise<CategoryInfo[]> {
  const month = await prisma.month.findFirst({
    where: {
      householdId,
      isTemplate: false,
      columns: { some: {} },
      OR: [{ year: { lt: selected.year } }, { year: selected.year, month: { lte: selected.month } }],
    },
    orderBy: [{ year: "desc" }, { month: "desc" }],
    select: {
      columns: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: { name: true, emoji: true, fixed: true, budgetLimit: true, estimateWeekly: true },
      },
    },
  });
  const seen = new Set<string>();
  return (month?.columns ?? []).flatMap((c) => {
    const key = categoryKey(c.name);
    if (seen.has(key)) return [];
    seen.add(key);
    return [
      {
        name: c.name,
        emoji: c.emoji ?? (c.fixed ? FIXED_EMOJI : null),
        monthlyEstimate: c.budgetLimit === null ? null : Number(c.budgetLimit),
        weeklyEstimate: c.estimateWeekly === null ? null : Number(c.estimateWeekly),
      },
    ];
  });
}
