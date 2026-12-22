"use server";

// "Neue Kategorie" (T4). Needs EDITOR in the active household; the household
// id never comes from the client. Logic: category-create.ts.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { createCategory as create, type NewCategory, type NewCategoryResult } from "@/lib/category-create";
import { isSingleEmoji } from "@/lib/emoji";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";

const Input = z.object({
  monthId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(60),
  emoji: z.string().max(32).refine(isSingleEmoji).nullable(),
  estimate: z.object({ amount: z.number().min(0).max(100_000_000), per: z.enum(["week", "month"]) }).nullable(),
  everyMonth: z.boolean(),
});

export async function createCategory(
  input: NewCategory,
): Promise<NewCategoryResult | { ok: false; reason: "invalid" | "forbidden" }> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const household = await getActiveHousehold(session.user.id);
  if (!hasRole(household.role, "EDITOR")) return { ok: false, reason: "forbidden" };
  const result = await create(household.id, parsed.data);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
