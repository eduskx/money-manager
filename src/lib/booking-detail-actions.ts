"use server";

// Actions of the booking detail sheet. Reading needs VIEWER, writing EDITOR;
// a violation is a silent no-op. The household never comes from the client.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import type { BookingDetail } from "@/lib/booking-detail";
import * as db from "@/lib/booking-detail-db";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";

const Id = z.string().min(1).max(64);

async function household() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return getActiveHousehold(session.user.id);
}

export async function loadBookingDetail(id: string): Promise<BookingDetail | null> {
  const h = await household();
  return Id.safeParse(id).success ? db.loadBookingDetail(h.id, id) : null;
}

async function write(id: string, run: (householdId: string, id: string) => Promise<boolean>): Promise<boolean> {
  const h = await household();
  if (!hasRole(h.role, "EDITOR") || !Id.safeParse(id).success) return false;
  const ok = await run(h.id, id);
  if (ok) revalidatePath("/dashboard", "layout");
  return ok;
}

export async function forgetBookingRule(id: string): Promise<boolean> {
  return write(id, db.forgetBookingRule);
}

export async function deleteManualBooking(id: string): Promise<boolean> {
  return write(id, db.deleteManualBooking);
}

export async function stopRepeating(id: string): Promise<boolean> {
  return write(id, db.stopRepeating);
}
