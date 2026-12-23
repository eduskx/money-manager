import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { formatEuro } from "@/lib/format";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadInstallmentColumns, loadInstallments } from "@/lib/installment-plans";
import { installmentLoad, installmentOverview } from "@/lib/installments";
import { berlinYearMonth } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { LONG_MONTHS } from "@/lib/recurrence";
import { setSectionEmoji } from "@/lib/section-label-actions";
import { STANDARD_INSTALLMENT_EMOJI } from "@/lib/section-labels";
import { EditableHead } from "@/components/EditableHead";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { InstallmentList } from "@/components/installments/InstallmentList";
import { InstallmentLoad } from "@/components/installments/InstallmentLoad";
import { InstallmentSuggestions } from "@/components/installments/InstallmentSuggestions";
import { NewInstallmentButton } from "@/components/installments/NewInstallmentButton";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Raten" };

// Every Rate of the household, as of the running month (Edu's pick,
// 2026-12-23). `?rate=<id>` opens one, `?aus=grundlage` leads back to the
// Monatsgrundlage.
export default async function RatenPage({
  searchParams,
}: {
  searchParams: Promise<{ rate?: string | string[]; aus?: string | string[] }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const [household, params] = await Promise.all([getActiveHousehold(session.user.id), searchParams]);
  const now = new Date();
  const running = berlinYearMonth(now);
  const [items, columns, month] = await Promise.all([
    loadInstallments(household.id, now),
    loadInstallmentColumns(household.id, now),
    prisma.month.findFirst({
      where: { householdId: household.id, isTemplate: false, ...running },
      select: { id: true, _count: { select: { transactions: true } } },
    }),
  ]);
  const { monthTotal, remainingTotal } = installmentOverview(items);
  const editable = hasRole(household.role, "EDITOR");
  const monthName = LONG_MONTHS[running.month - 1];
  const open = items.some((i) => i.state !== "done");
  const fromBasis = params.aus === "grundlage";

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref={fromBasis ? "/dashboard/vorlage" : "/dashboard"}
        backLabel={fromBasis ? "Monatsgrundlage" : "Monat"}
        title="Raten"
        action={editable && <NewInstallmentButton month={running} columns={columns} />}
      />
      {open ? (
        <>
          <p className="mx-1 mt-1.5 text-callout text-muted tabular-nums">
            {formatEuro(monthTotal)} im {monthName} · noch {formatEuro(remainingTotal)} offen
          </p>
          <InstallmentLoad months={installmentLoad(items, running)} />
        </>
      ) : (
        <Card className="mt-4">
          <p className="text-body font-bold">{items.length > 0 ? "Alles abbezahlt" : "Noch keine Raten"}</p>
          <p className="mt-1 text-callout text-muted">
            Trag ein, was du abzahlst. Die App zählt mit, nimmt die Rate in jeden neuen Monat und hört nach der letzten
            auf.
          </p>
        </Card>
      )}
      <ReadOnlyScope readOnly={!editable}>
        <InstallmentList
          items={items}
          running={running}
          openId={typeof params.rate === "string" ? params.rate : null}
        />
        {editable && month && month._count.transactions > 0 && (
          <InstallmentSuggestions monthId={month.id} monthName={monthName} />
        )}
        {editable && (
          <Card className="mt-6">
            <EditableHead
              id="INSTALLMENTS"
              name="Symbol der Raten"
              className="text-body font-semibold"
              icon={{
                value: household.installmentEmoji,
                fallback: STANDARD_INSTALLMENT_EMOJI,
                action: setSectionEmoji,
              }}
            />
          </Card>
        )}
      </ReadOnlyScope>
    </div>
  );
}
