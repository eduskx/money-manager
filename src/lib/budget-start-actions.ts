"use server";

// Set or remove the household's start point (Profil > Budget > Startpunkt).

import { revalidatePath } from "next/cache";
import { AutoReason, Prisma } from "@prisma/client";
import { z } from "zod";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { categorizeInbox } from "@/lib/transactions";

const startSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  opening: z.number().finite().min(-10_000_000).max(10_000_000),
});

async function editableHousehold(): Promise<string | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const household = await getActiveHousehold(userId);
  return hasRole(household.role, "EDITOR") ? household.id : null;
}

/**
 * Counts the budget from this month on, starting with `opening`. Bookings
 * that now fall before the start leave the inbox ("before the plan").
 * Nothing is deleted. Returns false when not allowed or invalid.
 */
export async function setBudgetStart(input: { year: number; month: number; opening: number }): Promise<boolean> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return false;
  const householdId = await editableHousehold();
  if (!householdId) return false;
  const { year, month, opening } = parsed.data;
  await prisma.household.update({
    where: { id: householdId },
    data: { startYear: year, startMonth: month, openingBalance: new Prisma.Decimal(opening.toFixed(2)) },
  });
  await categorizeInbox(prisma, householdId);
  revalidatePath("/dashboard", "layout");
  return true;
}

/** Back to counting from the first month. */
export async function clearBudgetStart(): Promise<boolean> {
  const householdId = await editableHousehold();
  if (!householdId) return false;
  await prisma.household.update({
    where: { id: householdId },
    data: { startYear: null, startMonth: null, openingBalance: null },
  });
  // Bookings the start point had set aside go back to the inbox; the
  // automatic step decides again (the first month still bounds it).
  await prisma.transaction.updateMany({
    where: { householdId, ignored: true, autoReason: AutoReason.BEFORE_PLAN },
    data: { ignored: false, autoReason: null },
  });
  await categorizeInbox(prisma, householdId);
  revalidatePath("/dashboard", "layout");
  return true;
}
