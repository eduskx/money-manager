"use server";

// Server actions for linking bank bookings to a plan entry by hand
// ("Umsatz auswählen"). Logic: entry-manual-link.ts. Writing needs EDITOR
// in the active household; a VIEWER gets a silent no-op.

import { AutoReason, Section } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import {
  linkBookingsToEntry,
  loadLinkPicker,
  MAX_LINK_AT_ONCE,
  restoreLinks,
  setEntryRecognition,
  unlinkBooking,
  type LinkPicker,
  type LinkResult,
} from "@/lib/entry-manual-link";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";

const id = z.string().min(1).max(64);

async function householdFor(minRole: "VIEWER" | "EDITOR"): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  return hasRole(household.role, minRole) ? household.id : null;
}

function revalidateDashboard() {
  revalidatePath("/dashboard", "layout");
}

/** The picker's bookings, loaded when it opens. */
export async function loadEntryLinkPicker(entryId: string): Promise<LinkPicker | null> {
  const householdId = await householdFor("EDITOR");
  const parsed = id.safeParse(entryId);
  if (!householdId || !parsed.success) return null;
  return loadLinkPicker(householdId, parsed.data);
}

export async function linkBookings(entryId: string, transactionIds: string[]): Promise<LinkResult> {
  const householdId = await householdFor("EDITOR");
  const parsed = z
    .object({ entryId: id, transactionIds: z.array(id).min(1).max(MAX_LINK_AT_ONCE) })
    .safeParse({ entryId, transactionIds });
  if (!householdId || !parsed.success) return { ok: false };
  const result = await linkBookingsToEntry(householdId, parsed.data.entryId, parsed.data.transactionIds);
  if (result.ok) revalidateDashboard();
  return result;
}

const Snapshot = z.object({
  id,
  monthId: id.nullable(),
  section: z.nativeEnum(Section).nullable(),
  columnId: id.nullable(),
  ruleId: id.nullable(),
  autoReason: z.nativeEnum(AutoReason).nullable(),
  entryId: id.nullable(),
  entryManual: z.boolean(),
});

/** "Rückgängig" in the toast after a link. */
export async function undoLinkBookings(
  entryId: string,
  undo: z.input<typeof Snapshot>[],
  learnedKey: string | null,
): Promise<void> {
  const householdId = await householdFor("EDITOR");
  const parsed = z
    .object({ entryId: id, undo: z.array(Snapshot).min(1).max(MAX_LINK_AT_ONCE), learnedKey: z.string().max(200).nullable() })
    .safeParse({ entryId, undo, learnedKey });
  if (!householdId || !parsed.success) return;
  if (await restoreLinks(householdId, parsed.data.entryId, parsed.data.undo, parsed.data.learnedKey)) {
    revalidateDashboard();
  }
}

/** "Verknüpfung lösen": the booking goes back to "Zu prüfen". */
export async function unlinkEntryBooking(entryId: string, transactionId: string): Promise<void> {
  const householdId = await householdFor("EDITOR");
  const parsed = z.object({ entryId: id, transactionId: id }).safeParse({ entryId, transactionId });
  if (!householdId || !parsed.success) return;
  if (await unlinkBooking(householdId, parsed.data.entryId, parsed.data.transactionId)) revalidateDashboard();
}

/** "Künftig automatisch erkennen". */
export async function setEntryAutoRecognition(entryId: string, on: boolean): Promise<void> {
  const householdId = await householdFor("EDITOR");
  const parsed = z.object({ entryId: id, on: z.boolean() }).safeParse({ entryId, on });
  if (!householdId || !parsed.success) return;
  if (await setEntryRecognition(householdId, parsed.data.entryId, parsed.data.on)) revalidateDashboard();
}
