import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { getMonth, isMonthAfter, loadMonthChain, maxSelectableMonth } from "@/lib/month";
import { monthQuery, parseMonthParams } from "@/lib/month-params";
import { prisma } from "@/lib/prisma";
import { countRules } from "@/lib/category-rules";
import { hasTransactions, loadInbox, loadMonthTransactions } from "@/lib/transactions";
import { loadBankStatus } from "@/lib/bank/actions";
import { BankSync } from "@/components/bank/BankSync";
import { IconChevronRight, IconList } from "@/components/icons";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { ImportButton } from "@/components/transactions/ImportSheet";
import { InboxList } from "@/components/transactions/InboxList";
import { formatMonth } from "@/components/transactions/labels";
import { TransactionList } from "@/components/transactions/TransactionList";
import { Card, cx, focusRing } from "@/components/ui";

// Umsätze tab (prototype C): first the inbox ("zu prüfen") across all
// months, then the done transactions of the month in the month chip.
export default async function UmsaetzePage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const now = new Date();
  const { year, month } = parseMonthParams(await searchParams, now);
  const max = maxSelectableMonth();
  if (isMonthAfter(year, month, max)) redirect(`/dashboard/umsaetze${monthQuery(max)}`);

  const household = await getActiveHousehold(session.user.id);
  const canEdit = hasRole(household.role, "EDITOR");
  const [inbox, list, budgetMonth, chain, any, user, bank, ruleCount] = await Promise.all([
    loadInbox(household.id),
    loadMonthTransactions(household.id, year, month),
    getMonth(household.id, year, month),
    loadMonthChain(household.id, household.carryOver),
    hasTransactions(household.id),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { isGuest: true } }),
    // Only members allowed to use bank sync get anything back here.
    canEdit ? loadBankStatus() : Promise.resolve({ enabled: false as const }),
    countRules(household.id),
  ]);
  const columns = budgetMonth
    ? await prisma.expenseColumn.findMany({
        where: { monthId: budgetMonth.id },
        select: { id: true, name: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : null;
  const isGuest = Boolean(user?.isGuest);

  return (
    <div className="mx-auto max-w-[640px]">
      <AppHeader
        tool={
          <MonthChip
            year={year}
            month={month}
            maxYear={max.year}
            maxMonth={max.month}
            generatedKeys={Array.from(chain.keys())}
          />
        }
      />
      <div className="mx-1 mt-6 flex items-center justify-between gap-3">
        <h1 className="text-title">Umsätze</h1>
        {any && canEdit && <ImportButton showSample={isGuest} />}
      </div>

      {bank.enabled && <BankSync connections={bank.connections} hasCredential={bank.hasCredential} />}

      {!any ? (
        <Card padding="lg" className="mt-4 text-center">
          <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-sunken text-muted">
            <IconList className="h-7 w-7" />
          </span>
          <h2 className="mt-4 text-section">Noch keine Umsätze</h2>
          <p className="mx-auto mt-1.5 max-w-xs text-callout text-muted">
            Hol sie aus deiner Bank, dann musst du nichts mehr abtippen.
          </p>
          {canEdit && (
            <div className="mt-5">
              <ImportButton variant={bank.enabled ? "outline" : "primary"} block showSample={isGuest} />
            </div>
          )}
        </Card>
      ) : (
        <>
          {inbox.total > 0 && (
            <section aria-labelledby="inbox-heading" className="mt-4">
              <h2 id="inbox-heading" className="mx-1 mb-2.5 text-callout font-semibold text-muted">
                {inbox.total === 1 ? "1 Umsatz zu prüfen" : `${inbox.total} Umsätze zu prüfen`}
              </h2>
              <InboxList items={inbox.items} readOnly={!canEdit} />
            </section>
          )}

          <section aria-labelledby="list-heading" className="mt-6">
            <h2 id="list-heading" className="mx-1 mb-2.5 text-section">
              {formatMonth(year, month)}
            </h2>
            {list.length > 0 ? (
              <TransactionList items={list} year={year} month={month} columns={columns} readOnly={!canEdit} />
            ) : (
              <Card className="text-callout text-muted">
                {inbox.total > 0
                  ? "Noch nichts zugeordnet. Was du oben zuordnest, erscheint hier."
                  : "In diesem Monat gibt es keine Umsätze."}
              </Card>
            )}
          </section>

          {ruleCount > 0 && (
            <Link
              href="/dashboard/umsaetze/regeln"
              className={cx(
                "mt-6 flex min-h-14 items-center gap-3 rounded-card bg-surface px-4 py-3",
                "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
                focusRing,
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold">Regeln</span>
                <span className="block text-caption text-muted">
                  {ruleCount === 1 ? "1 Händler" : `${ruleCount} Händler`} ordnet Monatsblick automatisch zu
                </span>
              </span>
              <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
            </Link>
          )}
        </>
      )}
    </div>
  );
}
