"use server";

// Rename a merchant for the active household. Writing needs EDITOR; a
// VIEWER gets a silent no-op, like every other action. The household id
// never comes from the client; the merchant key must belong to one of its
// bookings.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { keepMerchantName, keepMerchantNames, renameMerchant, type RenameResult } from "@/lib/merchant-names";

const Input = z.object({
  key: z.string().min(1).max(120),
  // Longer input is refused by cleanMerchantName; this only caps the payload.
  name: z.string().max(200),
});

export async function setMerchantName(key: string, name: string): Promise<RenameResult> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const parsed = Input.safeParse({ key, name });
  if (!hasRole(household.role, "EDITOR") || !parsed.success) return { ok: false };
  const result = await renameMerchant(household.id, parsed.data.key, parsed.data.name);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

/** "Passt so": keep the bank's name and mark the merchant as checked. */
export async function confirmMerchantName(key: string): Promise<boolean> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const parsed = Input.shape.key.safeParse(key);
  if (!hasRole(household.role, "EDITOR") || !parsed.success) return false;
  const ok = await keepMerchantName(household.id, parsed.data);
  if (ok) revalidatePath("/dashboard", "layout");
  return ok;
}

/** The most merchants one "Passt so" selection may send (payload cap). */
const MAX_KEYS = 1000;

/** "Passt so" for every selected merchant. Returns how many were checked. */
export async function confirmMerchantNames(keys: string[]): Promise<number> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const parsed = z.array(Input.shape.key).min(1).max(MAX_KEYS).safeParse(keys);
  if (!hasRole(household.role, "EDITOR") || !parsed.success) return 0;
  const count = await keepMerchantNames(household.id, parsed.data);
  if (count > 0) revalidatePath("/dashboard", "layout");
  return count;
}
