"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { prisma } from "@/lib/prisma";
import { sectionEmojiToStore, sectionNameToStore, type LabeledSection } from "@/lib/section-labels";

function readSection(formData: FormData): LabeledSection | null {
  const id = String(formData.get("id") ?? "");
  return id === "INCOME" || id === "RUECKLAGE" ? id : null;
}

async function editableHouseholdId(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  const household = await getActiveHousehold(session.user.id);
  return hasRole(household.role, "EDITOR") ? household.id : null;
}

/** Fields: `id` (INCOME | RUECKLAGE), `name`; the standard name resets it. */
export async function renameSection(formData: FormData) {
  const section = readSection(formData);
  const householdId = await editableHouseholdId();
  if (!section || !householdId) return;

  const name = sectionNameToStore(section, String(formData.get("name") ?? ""));
  await prisma.household.update({
    where: { id: householdId },
    data: section === "INCOME" ? { incomeName: name } : { reserveName: name },
  });
  revalidatePath("/dashboard", "layout");
}

/** Fields: `id` (INCOME | RUECKLAGE | INSTALLMENTS), `emoji`; empty = the standard one. */
export async function setSectionEmoji(formData: FormData) {
  const target = formData.get("id") === "INSTALLMENTS" ? "INSTALLMENTS" : readSection(formData);
  const householdId = await editableHouseholdId();
  if (!target || !householdId) return;

  const emoji = sectionEmojiToStore(String(formData.get("emoji") ?? ""));
  if (emoji === undefined) return;
  await prisma.household.update({
    where: { id: householdId },
    data:
      target === "INCOME"
        ? { incomeEmoji: emoji }
        : target === "RUECKLAGE"
          ? { reserveEmoji: emoji }
          : { installmentEmoji: emoji },
  });
  revalidatePath("/dashboard", "layout");
}
