"use server";

// Server actions for the rules page. Writing needs EDITOR in the active
// household; a VIEWER gets a silent no-op, like every other action. The
// household id never comes from the client.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { deleteRule, restoreRule, updateRule, type DeletedRule } from "@/lib/category-rules";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";

async function editableHouseholdId(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  return hasRole(household.role, "EDITOR") ? household.id : null;
}

const Id = z.string().min(1).max(64);

const Target = z.union([
  z.object({ ignore: z.literal(true) }).strict(),
  z.object({
    ignore: z.literal(false),
    section: z.enum(["INCOME", "RUECKLAGE"]),
  }).strict(),
  z.object({
    ignore: z.literal(false),
    section: z.literal("EXPENSE"),
    columnName: z.string().trim().min(1).max(60),
  }),
]);

export type RuleTargetInput = z.input<typeof Target>;

function revalidate() {
  revalidatePath("/dashboard", "layout");
}

export async function changeRuleTarget(
  ruleId: string,
  target: RuleTargetInput,
): Promise<{ ok: true; moved: number } | { ok: false }> {
  const householdId = await editableHouseholdId();
  const id = Id.safeParse(ruleId);
  const parsed = Target.safeParse(target);
  if (!householdId || !id.success || !parsed.success) return { ok: false };
  const res = await updateRule(householdId, id.data, parsed.data);
  if (!res) return { ok: false };
  revalidate();
  return { ok: true, moved: res.moved };
}

export async function removeRule(ruleId: string): Promise<DeletedRule | null> {
  const householdId = await editableHouseholdId();
  const id = Id.safeParse(ruleId);
  if (!householdId || !id.success) return null;
  const deleted = await deleteRule(householdId, id.data);
  if (deleted) revalidate();
  return deleted;
}

const Deleted = z.object({
  key: z.string().min(1).max(200),
  label: z.string().min(1).max(200),
  target: Target,
  monthOffset: z.number().int().min(-1).max(1).optional(),
});

export async function undoRemoveRule(deleted: DeletedRule): Promise<void> {
  const householdId = await editableHouseholdId();
  const parsed = Deleted.safeParse(deleted);
  if (!householdId || !parsed.success) return;
  if (await restoreRule(householdId, parsed.data)) revalidate();
}
