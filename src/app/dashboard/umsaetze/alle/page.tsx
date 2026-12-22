import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { loadCategoryChoices } from "@/lib/merchant-category";
import { maxSelectableMonth } from "@/lib/month";
import { monthQuery } from "@/lib/month-params";
import { prisma } from "@/lib/prisma";
import { parseSearchParams } from "@/lib/search-filters";
import { loadCategoryNames, SEARCH_LIMIT, searchTransactions } from "@/lib/transaction-search";
import type { ColumnOption } from "@/lib/transactions";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatMonth, formatSigned } from "@/components/transactions/labels";
import { SearchControls } from "@/components/transactions/SearchControls";
import { SearchMerchantCard } from "@/components/transactions/SearchMerchantCard";
import { TransactionList } from "@/components/transactions/TransactionList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Alle Umsätze" };

/** `?aus=<category id>`: back to that category's sheet in the Monat tab. */
async function backLink(householdId: string, aus: string | undefined) {
  const column = aus
    ? await prisma.expenseColumn.findFirst({
        where: { id: aus, month: { householdId, isTemplate: false } },
        select: { id: true, name: true, month: { select: { year: true, month: true } } },
      })
    : null;
  if (!column?.month.year || !column.month.month) return { href: "/dashboard/umsaetze", label: "Umsätze" };
  const month = monthQuery({ year: column.month.year, month: column.month.month });
  return { href: `/dashboard${month}#spalte-${column.id}`, label: column.name };
}

// The one list of bookings (T5, Edu's pick A): the search on the tab, "Alle
// 23 Umsätze" of a month and a category's sheet all lead here, each with its
// filters set. Grouped by the month a booking counts for.
export default async function AlleUmsaetzePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const sp = await searchParams;
  const filters = parseSearchParams(sp);
  const origin = typeof sp.aus === "string" ? sp.aus : undefined;
  const now = new Date();
  const max = maxSelectableMonth();
  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");

  const [categories, result, back] = await Promise.all([
    loadCategoryNames(household.id),
    searchTransactions(household.id, filters),
    backLink(household.id, origin),
  ]);

  // Columns of each month, so a tap can move a row there.
  const months = result.groups.length
    ? await prisma.month.findMany({
        where: { householdId: household.id, isTemplate: false, OR: result.groups.map(({ year, month }) => ({ year, month })) },
        select: {
          year: true,
          month: true,
          columns: { select: { id: true, name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
        },
      })
    : [];
  // Chips for the merchant card's "Kategorie" sheet.
  const choices = result.merchant && canEdit ? await loadCategoryChoices(household.id) : [];
  const columnsByKey = new Map<string, ColumnOption[]>(months.map((m) => [`${m.year}-${m.month}`, m.columns]));

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader backHref={back.href} backLabel={back.label} title="Alle Umsätze" />
      <div className="mt-4">
        <SearchControls
          filters={filters}
          categories={categories}
          origin={origin}
          focusField={sp.suchen === "1"}
          today={{ year: now.getFullYear(), month: now.getMonth() + 1 }}
          max={{ year: max.year, month: max.month }}
        />
      </div>

      {result.total === 0 ? (
        <Card className="mt-5 text-callout text-muted">
          {filters.q ? "Nichts gefunden. Probier ein anderes Wort oder weniger Filter." : "Hier gibt es keine Umsätze."}
        </Card>
      ) : (
        <>
          {result.merchant && (
            <SearchMerchantCard merchant={result.merchant} categories={choices} readOnly={!canEdit} />
          )}
          <p className="mx-1 mt-4 text-callout text-muted" aria-live="polite">
            {result.total === 1 ? "1 Umsatz" : `${result.total} Umsätze`} ·{" "}
            <span className="font-semibold text-ink tabular-nums">{formatSigned(result.sum, "EUR")}</span>
          </p>
          {result.groups.map((g) => (
            <section key={`${g.year}-${g.month}`} aria-label={formatMonth(g.year, g.month)} className="mt-5">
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
          {result.total > SEARCH_LIMIT && (
            <p className="mx-1 mt-5 text-callout text-muted">
              Das sind die neuesten {SEARCH_LIMIT}. Für ältere wähl oben einen Zeitraum.
            </p>
          )}
        </>
      )}
    </div>
  );
}
