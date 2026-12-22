// Creates a category from the "Neue Kategorie" sheet (T4, Edu's pick D).
// Server only (Prisma). The caller checks the role and passes the household.

import { Prisma } from "@prisma/client";

import { AVERAGE_DAYS_IN_MONTH, daysInMonth, monthlyFromWeekly } from "@/lib/estimate";
import { lockHousehold } from "@/lib/household";
import { MAX_EXPENSE_COLUMNS } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { findColumnByName } from "@/lib/transaction-rules";
import { categorizeInbox } from "@/lib/transactions";

export type NewCategory = {
  monthId: string;
  name: string;
  /** null = the default icon. */
  emoji: string | null;
  /** null = "Feste Beträge". A Richtwert left empty is 0: nothing planned yet. */
  estimate: { amount: number; per: "week" | "month" } | null;
  /** Also add it to the existing later months and the Monatsgrundlage. */
  everyMonth: boolean;
};

export type NewCategoryResult = { ok: true } | { ok: false; reason: "not-found" | "name-taken" | "too-many" };

const monthSelect = {
  id: true,
  isTemplate: true,
  year: true,
  month: true,
  columns: { select: { id: true, name: true, position: true } },
} satisfies Prisma.MonthSelect;

type TargetMonth = Prisma.MonthGetPayload<{ select: typeof monthSelect }>;

/** The Richtwert fields for one month: a weekly amount depends on its days. */
function estimateFields(estimate: NewCategory["estimate"], at: Pick<TargetMonth, "year" | "month">) {
  if (!estimate) return {};
  const dec = (n: number) => new Prisma.Decimal(n.toFixed(2));
  if (estimate.per === "month") return { budgetLimit: dec(estimate.amount) };
  const days = at.year !== null && at.month !== null ? daysInMonth(at.year, at.month) : AVERAGE_DAYS_IN_MONTH;
  return { estimateWeekly: dec(estimate.amount), budgetLimit: dec(monthlyFromWeekly(estimate.amount, days)) };
}

/**
 * Adds the category at the end of the month and, with `everyMonth`, of every
 * later month and the Monatsgrundlage that has none of that name yet.
 */
export async function createCategory(householdId: string, input: NewCategory): Promise<NewCategoryResult> {
  return prisma.$transaction(async (db) => {
    // A double tap waits here and then finds the name taken.
    await lockHousehold(db, householdId);
    const month = await db.month.findFirst({ where: { id: input.monthId, householdId }, select: monthSelect });
    if (!month) return { ok: false, reason: "not-found" } as const;
    if (findColumnByName(month.columns, input.name)) return { ok: false, reason: "name-taken" } as const;
    if (month.columns.length >= MAX_EXPENSE_COLUMNS) return { ok: false, reason: "too-many" } as const;

    const others =
      input.everyMonth && !month.isTemplate
        ? await db.month.findMany({
            where: {
              householdId,
              OR: [
                { isTemplate: true },
                { year: { gt: month.year! } },
                { year: month.year!, month: { gt: month.month! } },
              ],
            },
            select: monthSelect,
          })
        : [];
    const targets = [
      month,
      ...others.filter((m) => m.columns.length < MAX_EXPENSE_COLUMNS && !findColumnByName(m.columns, input.name)),
    ];
    await db.expenseColumn.createMany({
      data: targets.map((m) => ({
        monthId: m.id,
        name: input.name,
        emoji: input.emoji,
        position: Math.max(-1, ...m.columns.map((c) => c.position)) + 1,
        ...estimateFields(input.estimate, m),
      })),
    });
    // Waiting bookings can now find the category by its name.
    await categorizeInbox(db, householdId);
    return { ok: true } as const;
  });
}
