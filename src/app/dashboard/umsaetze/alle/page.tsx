import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { getMonth, isMonthAfter, maxSelectableMonth } from "@/lib/month";
import { monthQuery, parseMonthParams } from "@/lib/month-params";
import { prisma } from "@/lib/prisma";
import { loadMonthTransactions } from "@/lib/transactions";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatMonth } from "@/components/transactions/labels";
import { TransactionList } from "@/components/transactions/TransactionList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Alle Umsätze" };

// Every done transaction of one month ("Alle 23 Umsätze" on the tab).
export default async function AlleUmsaetzePage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { year, month } = parseMonthParams(await searchParams, new Date());
  const max = maxSelectableMonth();
  if (isMonthAfter(year, month, max)) redirect(`/dashboard/umsaetze/alle${monthQuery(max)}`);

  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const [list, budgetMonth] = await Promise.all([
    loadMonthTransactions(household.id, year, month),
    getMonth(household.id, year, month),
  ]);
  const columns = budgetMonth
    ? await prisma.expenseColumn.findMany({
        where: { monthId: budgetMonth.id },
        select: { id: true, name: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : null;

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref={`/dashboard/umsaetze${monthQuery({ year, month })}`}
        backLabel="Umsätze"
        title={formatMonth(year, month)}
        subtitle={list.length === 1 ? "1 Umsatz" : `${list.length} Umsätze`}
      />
      <div className="mt-4">
        {list.length > 0 ? (
          <TransactionList items={list} year={year} month={month} columns={columns} readOnly={!canEdit} />
        ) : (
          <Card className="text-callout text-muted">In diesem Monat gibt es keine Umsätze.</Card>
        )}
      </div>
    </div>
  );
}
