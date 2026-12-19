"use server";

// "Kategorie" on the search's merchant card. Writing needs EDITOR; a
// VIEWER gets a silent no-op. The household never comes from the client.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { type MerchantCategoryResult, setMerchantCategory } from "@/lib/merchant-category";
import { SEARCH_LIMIT } from "@/lib/transaction-search";

const Input = z.object({
  key: z.string().min(1).max(120),
  category: z.string().min(1).max(120),
  transactionIds: z.array(z.string().min(1).max(64)).max(SEARCH_LIMIT),
  resort: z.boolean(),
});

export async function setMerchantCategoryAction(input: z.input<typeof Input>): Promise<MerchantCategoryResult> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const parsed = Input.safeParse(input);
  if (!hasRole(household.role, "EDITOR") || !parsed.success) return { ok: false };
  const result = await setMerchantCategory(household.id, parsed.data);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
