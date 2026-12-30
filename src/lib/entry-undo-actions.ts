"use server";

// "Rückgängig" after deleting an entry (entry-undo.ts). Needs EDITOR.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { DeletedSchema, restoreDeleted, type Deleted } from "@/lib/entry-undo";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";

/** False when it could not be restored, e.g. its month is gone. */
export async function undoDelete(deleted: Deleted): Promise<boolean> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const parsed = DeletedSchema.safeParse(deleted);
  if (!hasRole(household.role, "EDITOR") || !parsed.success) return false;
  const restored = await restoreDeleted(household.id, parsed.data);
  if (restored) revalidatePath("/dashboard", "layout");
  return restored;
}
