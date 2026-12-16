import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadRules } from "@/lib/category-rules";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { IconList } from "@/components/icons";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { RuleList } from "@/components/transactions/RuleList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Regeln" };

// Learned merchant rules: where new transactions of a merchant land. Below
// the Umsätze tab; the rules themselves are learned there by assigning.
export default async function RegelnPage({
  searchParams,
}: {
  searchParams: Promise<{ ansicht?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const { rules, columnNames } = await loadRules(household.id);
  const grouped = (await searchParams).ansicht === "gruppiert";

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref="/dashboard/umsaetze"
        backLabel="Umsätze"
        title="Regeln"
        subtitle={
          rules.length > 0
            ? "So ordnet Monatsblick neue Umsätze automatisch zu."
            : undefined
        }
      />

      {rules.length === 0 ? (
        <Card padding="lg" className="mt-4 text-center">
          <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-sunken text-muted">
            <IconList className="h-7 w-7" />
          </span>
          <h2 className="mt-4 text-section">Noch keine Regeln</h2>
          <p className="mx-auto mt-1.5 max-w-xs text-callout text-muted">
            Ordne einen Umsatz zu, dann merkt sich Monatsblick den Händler für die nächsten Male.
          </p>
        </Card>
      ) : (
        <RuleList rules={rules} columnNames={columnNames} readOnly={!canEdit} grouped={grouped} />
      )}
    </div>
  );
}
