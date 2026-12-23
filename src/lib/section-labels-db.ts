// The household's names of Einnahmen and Rücklagen, for texts built on the
// server. Pages have them on the household; client components use
// `useSectionLabels`.

import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { sectionLabels, STANDARD_SECTION_LABELS, type SectionLabels } from "@/lib/section-labels";

/** Cached per request: several lists of one page need them. */
export const loadSectionLabels = cache(async (householdId: string): Promise<SectionLabels> => {
  const household = await prisma.household.findUnique({
    where: { id: householdId },
    select: { incomeName: true, incomeEmoji: true, reserveName: true, reserveEmoji: true },
  });
  return household ? sectionLabels(household) : STANDARD_SECTION_LABELS;
});
