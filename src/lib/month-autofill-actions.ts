"use server";

// The two answers to "‹Monat› ist schon ausgefüllt" (T4). Both need EDITOR
// in the active household; anything else is a silent no-op.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { dismissAutofillNote, takePreviousPlan } from "@/lib/month-autofill";

const MonthId = z.string().min(1).max(64);

async function run(formData: FormData, change: (householdId: string, monthId: string) => Promise<unknown>) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const monthId = MonthId.safeParse(formData.get("monthId"));
  const household = await getActiveHousehold(session.user.id);
  if (!monthId.success || !hasRole(household.role, "EDITOR")) return;
  await change(household.id, monthId.data);
  revalidatePath("/dashboard", "layout");
}

/** "Lieber den Plan vom Dezember nehmen". */
export async function switchToPreviousPlan(formData: FormData): Promise<void> {
  await run(formData, takePreviousPlan);
}

export async function closeAutofillNote(formData: FormData): Promise<void> {
  await run(formData, dismissAutofillNote);
}
