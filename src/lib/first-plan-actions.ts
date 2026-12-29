"use server";

// The guided setup. Needs EDITOR in the active household; the household id
// never comes from the client. Logic: first-plan-db.ts.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { isSingleEmoji } from "@/lib/emoji";
import { berlinToday } from "@/lib/entry-pill";
import { createFirstPlan } from "@/lib/first-plan-db";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { CHECK_INPUT } from "@/lib/messages";
import { MAX_EXPENSE_COLUMNS } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { categorizeInbox } from "@/lib/transactions";

const Money = z.number().min(0).max(1_000_000);

const Input = z.object({
  /** null = "Ohne Monatsgrundlage starten". */
  income: Money.positive().nullable(),
  categories: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        emoji: z.string().max(32).refine(isSingleEmoji).nullable(),
        estimate: z.object({ amount: Money, per: z.enum(["week", "month"]) }),
      }),
    )
    .max(MAX_EXPENSE_COLUMNS - 1),
});

/** Saves the setup and opens the Monat tab. Returns only when something is wrong. */
export async function finishSetup(input: z.input<typeof Input>): Promise<{ error: string }> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { error: CHECK_INPUT };
  const household = await getActiveHousehold(session.user.id);
  if (!hasRole(household.role, "EDITOR")) return { error: "Du kannst in diesem Haushalt nichts anlegen." };

  const [year, month] = berlinToday(new Date()).split("-").map(Number);
  const created = await createFirstPlan({ householdId: household.id, userId: session.user.id }, parsed.data, { year, month });
  // Bookings that came in before the setup can now find their place.
  if (created) await categorizeInbox(prisma, household.id);
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard");
}
