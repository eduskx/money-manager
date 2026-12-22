import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadMerchants } from "@/lib/merchant-names";
import { subscriptionTotals } from "@/lib/subscriptions";
import { loadSubscriptionList } from "@/lib/transaction-search";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatCents } from "@/components/transactions/labels";
import { SubscriptionList } from "@/components/transactions/SubscriptionList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Abos & Verträge" };

// Recurring payments found in the household's transactions, plus the
// household's own choices: "Kein Abo" and subscriptions added by hand (P6).
export default async function AbosPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const today = new Date();
  const [list, merchants] = await Promise.all([
    loadSubscriptionList(household.id, today),
    loadMerchants(household.id),
  ]);
  const shown = new Set(list.shown.map((s) => s.key));
  const bookingCounts = Object.fromEntries(merchants.filter((m) => shown.has(m.key)).map((m) => [m.key, m.count]));
  const totals = subscriptionTotals(list.shown);
  const count = list.shown.length;

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader backHref="/dashboard/umsaetze" backLabel="Umsätze" title="Abos & Verträge" />
      {count > 0 && (
        <Card padding="lg" className="mt-4">
          <p className="text-caption font-semibold text-muted">Laufende Kosten</p>
          <p className="mt-0.5 text-display font-bold tabular-nums">
            {formatCents(totals.monthly)} <span className="text-body font-medium text-muted">im Monat</span>
          </p>
          <p className="mt-0.5 text-callout text-muted tabular-nums">
            {formatCents(totals.yearly)} im Jahr · {count === 1 ? "1 Abo" : `${count} Abos`}
          </p>
        </Card>
      )}
      <SubscriptionList
        list={list}
        bookingCounts={bookingCounts}
        today={today.toISOString().slice(0, 10)}
        readOnly={!hasRole(household.role, "EDITOR")}
      />
    </div>
  );
}
