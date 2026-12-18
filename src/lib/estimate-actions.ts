"use server";

import { auth } from "@/auth";
import { memberOf } from "@/lib/household";
import { prisma } from "@/lib/prisma";
import { loadWeeklyHistory } from "@/lib/estimate-db";
import type { WeeklyHistory } from "@/lib/estimate";

export type ColumnInsights = WeeklyHistory & {
  /** Merchants whose rules put bookings into this category (by name). */
  merchants: string[];
};

/**
 * For the Richtwert sheet: the category's last weeks and the merchants it is
 * recognized by. Any member may read it (viewers see the sheet too).
 */
export async function loadColumnInsights(columnId: string): Promise<ColumnInsights | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId || typeof columnId !== "string") return null;

  const column = await prisma.expenseColumn.findFirst({
    where: { id: columnId, month: { household: memberOf(userId, "VIEWER") } },
    select: { name: true, month: { select: { householdId: true } } },
  });
  if (!column) return null;
  const householdId = column.month.householdId;

  const [history, rules] = await Promise.all([
    loadWeeklyHistory(prisma, householdId, column.name),
    prisma.categoryRule.findMany({
      where: { householdId, ignore: false, columnName: { equals: column.name, mode: "insensitive" } },
      select: { label: true },
      orderBy: { updatedAt: "desc" },
      take: 8,
    }),
  ]);
  return { ...history, merchants: rules.map((r) => r.label) };
}
