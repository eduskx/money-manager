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
  loadSectionTransactions,
  removeColumnEntries,
  setCustomTitle,
  type CategoryTransaction,
} from "@/lib/category-transactions";
import { MAX_ASSIGN_AT_ONCE, type BookingTarget, type PickerRow } from "@/lib/booking-picker";
import { assignBookings, loadPickerRows, takeOutBooking } from "@/lib/booking-picker-db";
import { prisma } from "@/lib/prisma";
import { assignTransaction as assign } from "@/lib/transactions";

const Id = z.string().min(1).max(64);
const Target = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("column"), columnId: Id }),
  z.object({ kind: z.literal("section"), section: z.enum(["INCOME", "RUECKLAGE"]) }),
]);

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

/** The bookings of a category (by its column) or of Einnahmen/Rücklagen of a month. */
export async function loadTargetTransactions(
  monthId: string,
  target: BookingTarget,
): Promise<CategoryTransaction[] | null> {
  const h = await household();
  const t = Target.safeParse(target);
  if (!Id.safeParse(monthId).success || !t.success) return null;
  return t.data.kind === "column"
    ? loadCategoryTransactions(h.id, t.data.columnId)
    : loadSectionTransactions(h.id, monthId, t.data.section);
}

/** Every booking of the month that "Umsatz zuweisen" can pull into the target. */
export async function loadAssignableBookings(monthId: string, target: BookingTarget): Promise<PickerRow[] | null> {
  const h = await household();
  const t = Target.safeParse(target);
  if (!Id.safeParse(monthId).success || !t.success) return null;
  return loadPickerRows(h.id, monthId, t.data);
}

/** Puts the chosen bookings into the target of the month (by hand, no rule). */
export async function assignBookingsTo(monthId: string, ids: string[], target: BookingTarget): Promise<number> {
  const h = await household();
  const t = Target.safeParse(target);
  const list = z.array(Id).min(1).max(MAX_ASSIGN_AT_ONCE).safeParse(ids);
  if (!hasRole(h.role, "EDITOR") || !Id.safeParse(monthId).success || !t.success || !list.success) return 0;
  const count = await assignBookings(h.id, monthId, list.data, t.data);
  if (count > 0) revalidatePath("/dashboard", "layout");
  return count;
}

/**
 * Moves one booking of the sheet to another place of the SAME month (the
 * month of the sheet, which may differ from the booking date's). `learn`
 * teaches "‹Händler› immer hierhin".
 */
export async function moveTransaction(
  id: string,
  monthId: string,
  choice: { kind: "ignore" } | BookingTarget,
  learn: boolean,
): Promise<boolean> {
  const h = await household();
  if (!hasRole(h.role, "EDITOR") || !Id.safeParse(id).success || !Id.safeParse(monthId).success) return false;
  const parsed = z
    .union([z.object({ kind: z.literal("ignore") }), Target])
    .safeParse(choice);
  if (!parsed.success) return false;
  const month = await prisma.month.findFirst({
    where: { id: monthId, householdId: h.id, isTemplate: false },
    select: { year: true, month: true },
  });
  if (!month?.year || !month.month) return false;
  const c = parsed.data;
  const res = await assign({
    householdId: h.id,
    transactionId: id,
    choice: c.kind === "ignore" ? c : c.kind === "column" ? c : { kind: "section", section: c.section },
    month: { year: month.year, month: month.month },
    learn: learn === true,
  });
  if (res.ok) revalidatePath("/dashboard", "layout");
  return res.ok;
}

/** Takes a booking out of its category/section: back to "Zu prüfen". */
export async function takeOutTransaction(id: string, forgetRule: boolean): Promise<boolean> {
  const h = await household();
  if (!hasRole(h.role, "EDITOR") || !Id.safeParse(id).success) return false;
  const ok = await takeOutBooking(h.id, id, forgetRule === true);
  if (ok) revalidatePath("/dashboard", "layout");
  return ok;
}
