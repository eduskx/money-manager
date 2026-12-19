import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { prisma } from "@/lib/prisma";
import { loadCategoryChoices } from "@/lib/merchant-category";
import { parseSearchParams } from "@/lib/search-filters";
import { loadCategoryNames, SEARCH_LIMIT, searchTransactions } from "@/lib/transaction-search";
import type { ColumnOption } from "@/lib/transactions";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatMonth, formatSigned } from "@/components/transactions/labels";
import { SearchControls } from "@/components/transactions/SearchControls";
import { SearchMerchantCard } from "@/components/transactions/SearchMerchantCard";
import { TransactionList } from "@/components/transactions/TransactionList";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Umsätze suchen" };

// Search over every month (Edu's pick A): text, amount, type, category and
// period, results grouped by the month they count for.
export default async function SuchePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const filters = parseSearchParams(await searchParams);
  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const active = Boolean(filters.q || filters.category || filters.type !== "all" || filters.period !== "all");

  const [categories, result] = await Promise.all([
    loadCategoryNames(household.id),
    active ? searchTransactions(household.id, filters) : Promise.resolve(null),
  ]);

  // Columns of each result month, so a tap can move a row like in the month list.
  const months = result?.groups.length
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
  const choices = result?.merchant && canEdit ? await loadCategoryChoices(household.id) : [];
  const columnsByKey = new Map<string, ColumnOption[]>(months.map((m) => [`${m.year}-${m.month}`, m.columns]));

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader backHref="/dashboard/umsaetze" backLabel="Umsätze" title="Suchen" />
      <div className="mt-4">
        <SearchControls filters={filters} categories={categories} />
      </div>

      {!result ? (
        <p className="mx-1 mt-6 text-callout text-muted">
          Such nach Händler, Verwendungszweck oder Betrag, zum Beispiel „Netflix“ oder „13,99“. Die Suche geht über
          alle Monate.
        </p>
      ) : result.total === 0 ? (
        <Card className="mt-5 text-callout text-muted">Nichts gefunden. Probier ein anderes Wort oder weniger Filter.</Card>
      ) : (
        <>
          {result.merchant && (
            <SearchMerchantCard merchant={result.merchant} categories={choices} readOnly={!canEdit} />
          )}
          <p className="mx-1 mt-4 text-callout text-muted" aria-live="polite">
            {result.total === 1 ? "1 Treffer" : `${result.total} Treffer`}
            {result.total > SEARCH_LIMIT && `, die neuesten ${SEARCH_LIMIT}`} ·{" "}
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
        </>
      )}
    </div>
  );
}
