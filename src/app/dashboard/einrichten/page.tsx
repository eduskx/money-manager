import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { prisma } from "@/lib/prisma";
import { templateHasEntries } from "@/lib/month";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { FirstPlanForm } from "@/components/setup/FirstPlanForm";

// Onboarding step 1: the first plan, guided. Only for a household that has
// never been set up; everyone else lands in the budget.
export default async function EinrichtenPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const [months, hasTemplate] = await Promise.all([
    prisma.month.count({ where: { householdId: household.id, isTemplate: false } }),
    templateHasEntries(household.id),
  ]);
  if (months > 0 || hasTemplate || !hasRole(household.role, "EDITOR")) redirect("/dashboard/budget");

  return (
    <div className="mx-auto w-full max-w-[640px]">
      <SubPageHeader backHref="/dashboard" backLabel="Start" title="Ersten Plan anlegen" subtitle="Dauert eine Minute" />
      <FirstPlanForm />
    </div>
  );
}
