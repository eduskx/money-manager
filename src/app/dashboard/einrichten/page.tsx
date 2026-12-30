import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadBankStatus } from "@/lib/bank/actions";
import { loadSetupDefaults, needsSetup } from "@/lib/first-plan-db";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { SetupWizard } from "@/components/setup/SetupWizard";

export const metadata: Metadata = { title: "Einrichten" };

// The guided setup (Edu's pick A, 2026-12-29): bank, salary, categories. Only
// for a household without any plan; everyone else lands in the Monat tab.
export default async function EinrichtenPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  if (!hasRole(household.role, "EDITOR") || !(await needsSetup(household.id))) redirect("/dashboard");

  const [bank, defaults] = await Promise.all([loadBankStatus(), loadSetupDefaults(household.id)]);
  return (
    <SetupWizard
      householdId={household.id}
      bank={bank.enabled ? { connected: bank.connections.length > 0, hasCredential: bank.hasCredential, hasPasskey: bank.hasPasskey } : null}
      salary={defaults.salary}
      categories={defaults.categories}
    />
  );
}
