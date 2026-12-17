import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadInbox } from "@/lib/transactions";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { InboxList } from "@/components/transactions/InboxList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Zu prüfen" };

/** Enough for any real backlog; older rows show once these are done. */
const LIMIT = 200;

// Every transaction still to review, one card each, newest first. Reached
// by tapping the stacked inbox card on the Umsätze tab.
export default async function PruefenPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const inbox = await loadInbox(household.id, LIMIT);

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref="/dashboard/umsaetze"
        backLabel="Umsätze"
        title="Zu prüfen"
        subtitle={
          inbox.total === 0 ? undefined : inbox.total === 1 ? "1 Umsatz" : `${inbox.total} Umsätze`
        }
      />
      <div className="mt-4">
        {inbox.total === 0 ? (
          <Card className="text-callout text-muted">Alles geprüft. Neue Umsätze landen wieder hier.</Card>
        ) : (
          <InboxList items={inbox.items} readOnly={!canEdit} />
        )}
      </div>
    </div>
  );
}
