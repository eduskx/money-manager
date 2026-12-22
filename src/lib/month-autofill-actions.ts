"use server";

// The note "‹Monat› ist schon ausgefüllt" (T4). Needs EDITOR in the active
// household; anything else is a silent no-op.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { dismissAutofillNote } from "@/lib/month-autofill";

const MonthId = z.string().min(1).max(64);

/** Closes "‹Monat› ist schon ausgefüllt". */
export async function closeAutofillNote(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const monthId = MonthId.safeParse(formData.get("monthId"));
  const household = await getActiveHousehold(session.user.id);
  if (!monthId.success || !hasRole(household.role, "EDITOR")) return;
  await dismissAutofillNote(household.id, monthId.data);
  revalidatePath("/dashboard", "layout");
}
