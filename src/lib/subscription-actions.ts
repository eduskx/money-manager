"use server";

// "Abos & Verträge" choices for the active household (P6). Writing needs
// EDITOR; a VIEWER gets a silent no-op, like every other action. The
// household id never comes from the client.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import {
  addOwnSubscription,
  deleteOwnSubscription,
  hideSubscription,
  unhideSubscription,
  updateOwnSubscription,
} from "@/lib/subscription-choices";

const Key = z.string().min(1).max(120);
const Id = z.string().min(1).max(40);

const Own = z.object({
  name: z.string().trim().min(1).max(60),
  // Up to 100.000 € per charge, more is a typo.
  cents: z.number().int().positive().max(10_000_000),
  cadence: z.enum(["monthly", "yearly"]),
  anchor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`))),
  merchantKey: Key.nullish(),
});

export type OwnSubscriptionForm = z.input<typeof Own>;

async function editableHousehold() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  return hasRole(household.role, "EDITOR") ? household : null;
}

function revalidate() {
  revalidatePath("/dashboard/umsaetze", "layout");
}

/** "Kein Abo" (hidden = true) or back into the list (false). */
export async function setSubscriptionHidden(key: string, hidden: boolean): Promise<boolean> {
  const household = await editableHousehold();
  const parsed = Key.safeParse(key);
  if (!household || !parsed.success || key.startsWith("own:")) return false;
  if (hidden) await hideSubscription(household.id, parsed.data);
  else await unhideSubscription(household.id, parsed.data);
  revalidate();
  return true;
}

export async function createOwnSubscription(input: OwnSubscriptionForm): Promise<boolean> {
  const household = await editableHousehold();
  const parsed = Own.safeParse(input);
  if (!household || !parsed.success) return false;
  const id = await addOwnSubscription(household.id, parsed.data);
  if (id) revalidate();
  return id !== null;
}

export async function editOwnSubscription(id: string, input: OwnSubscriptionForm): Promise<boolean> {
  const household = await editableHousehold();
  const parsedId = Id.safeParse(id);
  const parsed = Own.safeParse(input);
  if (!household || !parsedId.success || !parsed.success) return false;
  const ok = await updateOwnSubscription(household.id, parsedId.data, parsed.data);
  if (ok) revalidate();
  return ok;
}

export async function removeOwnSubscription(id: string): Promise<boolean> {
  const household = await editableHousehold();
  const parsed = Id.safeParse(id);
  if (!household || !parsed.success) return false;
  const ok = await deleteOwnSubscription(household.id, parsed.data);
  if (ok) revalidate();
  return ok;
}
