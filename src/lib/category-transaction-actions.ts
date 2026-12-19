"use server";

// Actions of the category sheet's booking list (L3). Reading needs VIEWER,
// writing EDITOR; a violation is a silent no-op. The household never comes
// from the client.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import {
  loadCategoryTransactions,
  removeColumnEntries,
  setCustomTitle,
  type CategoryTransaction,
} from "@/lib/category-transactions";

const Id = z.string().min(1).max(64);

async function household() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return getActiveHousehold(session.user.id);
}

export async function loadColumnTransactions(columnId: string): Promise<CategoryTransaction[] | null> {
  const h = await household();
  if (!Id.safeParse(columnId).success) return null;
  return loadCategoryTransactions(h.id, columnId);
}

export async function renameTransaction(id: string, title: string): Promise<boolean> {
  const h = await household();
  if (!hasRole(h.role, "EDITOR") || !Id.safeParse(id).success || typeof title !== "string" || title.length > 200) {
    return false;
  }
  const ok = await setCustomTitle(h.id, id, title);
  if (ok) revalidatePath("/dashboard", "layout");
  return ok;
}

export async function clearColumnEntries(columnId: string): Promise<number> {
  const h = await household();
  if (!hasRole(h.role, "EDITOR") || !Id.safeParse(columnId).success) return 0;
  const count = await removeColumnEntries(h.id, columnId);
  if (count > 0) revalidatePath("/dashboard", "layout");
  return count;
}
