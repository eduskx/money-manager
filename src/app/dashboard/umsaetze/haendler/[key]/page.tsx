import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadCategoryChoices } from "@/lib/merchant-category";
import { merchantBack } from "@/lib/merchant-links";
import { prisma } from "@/lib/prisma";
import { loadMerchantBookings, SEARCH_LIMIT } from "@/lib/transaction-search";
import type { ColumnOption } from "@/lib/transactions";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatMonth, formatSigned } from "@/components/transactions/labels";
import { MerchantHeader } from "@/components/transactions/MerchantHeader";
import { TransactionList } from "@/components/transactions/TransactionList";

export const metadata: Metadata = { title: "Händler" };

// One merchant (S5, Edu's pick A): its numbers, rename / "Passt so" /
// "immer in Kategorie", then every booking by the month it counts for.
export default async function HaendlerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ aus?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { key } = await params;
  const back = merchantBack((await searchParams).aus);
  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const result = await loadMerchantBookings(household.id, decodeURIComponent(key));
  if (!result) notFound();

  // Columns of each month, so a tap can move a booking like in the month list.
  const [months, choices] = await Promise.all([
    prisma.month.findMany({
      where: { householdId: household.id, isTemplate: false, OR: result.groups.map(({ year, month }) => ({ year, month })) },
      select: {
        year: true,
        month: true,
        columns: { select: { id: true, name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
      },
    }),
    canEdit ? loadCategoryChoices(household.id) : Promise.resolve([]),
  ]);
  const columnsByKey = new Map<string, ColumnOption[]>(months.map((m) => [`${m.year}-${m.month}`, m.columns]));

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader backHref={back.href} backLabel={back.label} />
      <MerchantHeader merchant={result.merchant} categories={choices} readOnly={!canEdit} />

      {result.total > SEARCH_LIMIT && (
        <p className="mx-1 mt-4 text-callout text-muted">Die neuesten {SEARCH_LIMIT} von {result.total} Umsätzen.</p>
      )}
      {result.groups.map((g) => (
        <section key={`${g.year}-${g.month}`} aria-label={formatMonth(g.year, g.month)} className="mt-6">
          <div className="mx-1 mb-2.5 flex items-baseline justify-between gap-3">
            <h2 className="text-section">{formatMonth(g.year, g.month)}</h2>
            <span className="text-callout text-muted tabular-nums">{formatSigned(g.sum, "EUR")}</span>
          </div>
          <TransactionList
            items={g.items}
            year={g.year}
            month={g.month}
            columns={columnsByKey.get(`${g.year}-${g.month}`) ?? null}
            readOnly={!canEdit}
          />
        </section>
      ))}
    </div>
  );
}
