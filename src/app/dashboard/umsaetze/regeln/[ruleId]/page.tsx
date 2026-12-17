import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadRule } from "@/lib/category-rules";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadRuleTransactions } from "@/lib/transactions";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatMonth } from "@/components/transactions/labels";
import { RuleTargetCard } from "@/components/transactions/RuleDetail";
import { countLabel } from "@/components/transactions/rule-labels";
import { TransactionList } from "@/components/transactions/TransactionList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Regel" };

// One rule: where it sends the merchant, and every transaction it assigned
// so far, by month. A row opens the usual sheet to move it by hand (which
// takes it out of the rule).
export default async function RegelPage({ params }: { params: Promise<{ ruleId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { ruleId } = await params;
  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const [found, groups] = await Promise.all([
    loadRule(household.id, ruleId),
    loadRuleTransactions(household.id, ruleId),
  ]);
  // Deleted, or a rule of another household: back to the list.
  if (!found) redirect("/dashboard/umsaetze/regeln");
  const { rule, columnNames } = found;

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref="/dashboard/umsaetze/regeln"
        backLabel="Regeln"
        title={rule.label}
        subtitle={rule.suggested ? "Vorschlag von Claude" : "Automatisch zugeordnet"}
      />

      <RuleTargetCard rule={rule} columnNames={columnNames} readOnly={!canEdit} />

      {groups.length === 0 ? (
        <Card className="mt-6 text-callout text-muted">
          Diese Regel hat noch keinen Umsatz zugeordnet. Der nächste von {rule.label} landet automatisch hier.
        </Card>
      ) : (
        <>
          <p className="mx-1 mt-6 text-callout text-muted">
            {countLabel(rule.count)} bisher. Was du von Hand verschiebst, zählt nicht mehr zur Regel.
          </p>
          {groups.map((g) => (
            <section key={`${g.year}-${g.month}`} aria-label={formatMonth(g.year, g.month)} className="mt-4">
              <h2 className="mx-1 mb-2 text-callout font-semibold text-muted">{formatMonth(g.year, g.month)}</h2>
              <TransactionList items={g.items} year={g.year} month={g.month} columns={g.columns} readOnly={!canEdit} />
            </section>
          ))}
        </>
      )}
    </div>
  );
}
