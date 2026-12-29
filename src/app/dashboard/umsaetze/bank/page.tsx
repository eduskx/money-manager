import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadBankStatus } from "@/lib/bank/actions";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { BankSync } from "@/components/bank/BankSync";
import { SubPageHeader } from "@/components/shell/SubPageHeader";

export const metadata: Metadata = { title: "Bank" };

// Bank connections of the Umsätze tab: status, fetch now, renew, connect.
// The tab itself only shows one line per connection. The approval callback
// returns here (`?bank=`), so its toast shows next to the connection.
export default async function BankPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  if (!hasRole(household.role, "EDITOR")) redirect("/dashboard/umsaetze");
  const bank = await loadBankStatus();
  if (!bank.enabled) redirect("/dashboard/umsaetze");

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref="/dashboard/umsaetze"
        backLabel="Umsätze"
        title="Bank"
        subtitle="Neue Umsätze kommen beim Öffnen der App von selbst."
      />
      <BankSync
        connections={bank.connections}
        hasCredential={bank.hasCredential}
        hasPasskey={bank.hasPasskey}
        savingsAccounts={bank.savingsAccounts}
      />
    </div>
  );
}
