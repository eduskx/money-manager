"use server";

// Actions for "from a booking to a plan entry" (T2). Both need EDITOR in the
// active household; the household id never comes from the client. Logic:
// plan-from-booking.ts.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { acceptSuggestions } from "@/lib/column-suggestions";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { MAX_INSTALLMENTS, MIN_INSTALLMENTS } from "@/lib/installments";
import {
  createInstallment as create,
  loadPlanSuggestions,
  planFromBooking,
  type NewInstallmentInput,
  type NewInstallmentResult,
  type PlanFromBookingInput,
  type PlanFromBookingResult,
} from "@/lib/plan-from-booking";
import type { PlanSuggestion } from "@/lib/plan-suggestions";

const Id = z.string().min(1).max(64);

const Input = z.object({
  transactionId: Id,
  columnId: Id.optional(),
  label: z.string().trim().min(1).max(80).optional(),
  // Up to 1 million €, more is a typo.
  cents: z.number().int().positive().max(100_000_000).optional(),
  dueDay: z.number().int().min(1).max(31).nullable(),
  schedule: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("repeat"),
      every: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
    }),
    z.object({
      kind: z.literal("installment"),
      count: z.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS),
      first: z.object({
        year: z.number().int().min(2000).max(2200),
        month: z.number().int().min(1).max(12),
      }),
    }),
  ]),
});

async function editableHouseholdId(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  return hasRole(household.role, "EDITOR") ? household.id : null;
}

/** Steady charges and installments missing in the plan, loaded when a sheet opens. */
export async function loadPlanSuggestionList(): Promise<PlanSuggestion[]> {
  const householdId = await editableHouseholdId();
  return householdId ? loadPlanSuggestions(householdId) : [];
}

/** Turns a booking into a repeating entry or an installment. */
export async function createPlanFromBooking(
  input: PlanFromBookingInput,
): Promise<PlanFromBookingResult | { ok: false; reason: "invalid" | "forbidden" }> {
  const householdId = await editableHouseholdId();
  if (!householdId) return { ok: false, reason: "forbidden" };
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const result = await planFromBooking(householdId, parsed.data);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

const NewInstallment = z
  .object({
    columnId: Id,
    label: z.string().trim().min(1).max(80),
    cents: z.number().int().positive().max(100_000_000),
    count: z.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS),
    number: z.number().int().min(1),
  })
  .refine((v) => v.number <= v.count);

/** "Neue Rate" typed by hand, without a booking. */
export async function createInstallment(
  input: NewInstallmentInput,
): Promise<NewInstallmentResult | { ok: false; reason: "invalid" | "forbidden" }> {
  const householdId = await editableHouseholdId();
  if (!householdId) return { ok: false, reason: "forbidden" };
  const parsed = NewInstallment.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const result = await create(householdId, parsed.data);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

const Accept = z.object({ monthId: Id, transactionIds: z.array(Id).min(1).max(50) });

/** "3 eintragen" in a category sheet: the ticked suggestions become entries. */
export async function acceptColumnSuggestions(
  input: z.input<typeof Accept>,
): Promise<{ added: number; refused: string[] } | null> {
  const householdId = await editableHouseholdId();
  const parsed = Accept.safeParse(input);
  if (!householdId || !parsed.success) return null;
  const result = await acceptSuggestions(householdId, parsed.data.monthId, parsed.data.transactionIds);
  if (result.added > 0) revalidatePath("/dashboard", "layout");
  return result;
}
