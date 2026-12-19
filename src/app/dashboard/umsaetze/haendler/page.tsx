import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadMerchants } from "@/lib/merchant-names";
import { parseMonthParams } from "@/lib/month-params";
import { IconPencil } from "@/components/icons";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { MerchantList } from "@/components/transactions/MerchantList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Händlernamen" };

// Own names for merchants ("Rewe" instead of "REWE SAGT DANKE 4711"). Below
// the Umsätze tab, next to bank and rules (Edu's pick B). A tap opens the
// merchant's page with its bookings (S5, Edu's pick A).
// Grouped by the month selected in Umsätze (?y=&m=, else today).
export default async function HaendlerPage({ searchParams }: { searchParams: Promise<{ y?: string; m?: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const selected = parseMonthParams(await searchParams);
  const household = await getActiveHousehold(session.user.id);
  const merchants = await loadMerchants(household.id, selected);
  const canEdit = hasRole(household.role, "EDITOR");

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref="/dashboard/umsaetze"
        backLabel="Umsätze"
        title="Händlernamen"
        subtitle={
          merchants.length > 0
            ? canEdit
              ? "Tippe auf einen Händler, um seine Umsätze zu sehen, ihn umzubenennen oder einer Kategorie zuzuordnen. Gedrückt halten wählt mehrere aus."
              : "Tippe auf einen Händler, um seine Umsätze zu sehen."
            : undefined
        }
      />

      {merchants.length === 0 ? (
        <Card padding="lg" className="mt-4 text-center">
          <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-sunken text-muted">
            <IconPencil className="h-7 w-7" />
          </span>
          <h2 className="mt-4 text-section">Noch keine Händler</h2>
          <p className="mx-auto mt-1.5 max-w-xs text-callout text-muted">
            Sobald Umsätze da sind, kannst du ihren Händlern hier eigene Namen geben.
          </p>
        </Card>
      ) : (
        <MerchantList merchants={merchants} month={selected} readOnly={!canEdit} />
      )}
    </div>
  );
}
