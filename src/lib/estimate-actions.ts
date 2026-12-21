"use server";

import { auth } from "@/auth";
import { memberOf } from "@/lib/household";
import { prisma } from "@/lib/prisma";
import { loadWeeklyHistory } from "@/lib/estimate-db";
import type { WeeklyHistory } from "@/lib/estimate";

/**
 * For the Richtwert sheet: the category's last weeks (the "Automatisch
 * anpassen" line shows their average). Any member may read it (viewers see
 * the sheet too).
 */
export async function loadColumnInsights(columnId: string): Promise<WeeklyHistory | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId || typeof columnId !== "string") return null;

  const column = await prisma.expenseColumn.findFirst({
    where: { id: columnId, month: { household: memberOf(userId, "VIEWER") } },
    select: { name: true, month: { select: { householdId: true } } },
  });
  if (!column) return null;

  return loadWeeklyHistory(prisma, column.month.householdId, column.name);
}
