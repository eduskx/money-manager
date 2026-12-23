"use server";

// Actions for the household's Raten. Reading needs VIEWER, writing EDITOR in
// the active household; the household id never comes from the client. Logic:
// installment-plans.ts.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import * as db from "@/lib/installment-plans";
import type { InstallmentColumn, InstallmentDetail, InstallmentInput, InstallmentResult } from "@/lib/installment-plans";
import { MAX_INSTALLMENTS, MIN_INSTALLMENTS } from "@/lib/installments";

const Id = z.string().min(1).max(64);

const fields = {
  label: z.string().trim().min(1).max(80),
  // Up to 1 million €, more is a typo.
  cents: z.number().int().positive().max(100_000_000),
  count: z.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS),
  first: z.object({ year: z.number().int().min(2000).max(2200), month: z.number().int().min(1).max(12) }),
  dueDay: z.number().int().min(1).max(31).nullable(),
  columnId: Id,
};
const Create = z.object(fields);
// Paid off in its first month leaves a single installment.
const Patch = z.object({ ...fields, count: z.number().int().min(1).max(MAX_INSTALLMENTS) }).partial();

export type InstallmentActionResult = InstallmentResult | { ok: false; reason: "invalid" | "forbidden" };

async function household() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return getActiveHousehold(session.user.id);
}

async function write(run: (householdId: string) => Promise<InstallmentActionResult>): Promise<InstallmentActionResult> {
  const h = await household();
  if (!hasRole(h.role, "EDITOR")) return { ok: false, reason: "forbidden" };
  const result = await run(h.id);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

const INVALID = { ok: false, reason: "invalid" } as const;

export async function loadInstallmentDetail(id: string): Promise<InstallmentDetail | null> {
  const h = await household();
  return Id.safeParse(id).success ? db.loadInstallmentDetail(h.id, id) : null;
}

/** The categories a new Rate can go to. */
export async function loadInstallmentColumns(): Promise<InstallmentColumn[]> {
  return db.loadInstallmentColumns((await household()).id);
}

export async function createInstallment(input: InstallmentInput): Promise<InstallmentActionResult> {
  const parsed = Create.safeParse(input);
  return write(async (householdId) => (parsed.success ? db.createInstallment(householdId, parsed.data) : INVALID));
}

export async function updateInstallment(id: string, patch: Partial<InstallmentInput>): Promise<InstallmentActionResult> {
  const parsed = Patch.safeParse(patch);
  return write(async (householdId) =>
    parsed.success && Id.safeParse(id).success ? db.updateInstallment(householdId, id, parsed.data) : INVALID,
  );
}

export async function payOffInstallment(id: string): Promise<InstallmentActionResult> {
  return write(async (householdId) => (Id.safeParse(id).success ? db.payOffInstallment(householdId, id) : INVALID));
}

export async function deleteInstallment(id: string): Promise<InstallmentActionResult> {
  return write(async (householdId) =>
    Id.safeParse(id).success && (await db.deleteInstallment(householdId, id)) ? { ok: true, id } : INVALID,
  );
}

/** "Zu welcher Rate?" of a booking. */
export async function assignToInstallment(transactionId: string, id: string): Promise<InstallmentActionResult> {
  const valid = Id.safeParse(transactionId).success && Id.safeParse(id).success;
  return write(async (householdId) => (valid ? db.assignToInstallment(householdId, transactionId, id) : INVALID));
}
