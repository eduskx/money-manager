import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { getMonth, isMonthAfter, loadMonthChain, maxSelectableMonth } from "@/lib/month";
import { monthQuery, parseMonthParams } from "@/lib/month-params";
import { prisma } from "@/lib/prisma";
import { countRules } from "@/lib/category-rules";
import { countMerchantNames } from "@/lib/merchant-names";
import { hasTransactions, loadInbox, loadMonthTransactions } from "@/lib/transactions";
import { loadSubscriptions } from "@/lib/transaction-search";
import { subscriptionTotals } from "@/lib/subscriptions";
import { loadBankStatus } from "@/lib/bank/actions";
import { BankSync } from "@/components/bank/BankSync";
import { IconBank, IconChevronRight, IconList, IconPencil, IconSearch } from "@/components/icons";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { AddTransactionButton } from "@/components/transactions/AddTransactionButton";
import { ImportButton } from "@/components/transactions/ImportSheet";
import { InboxStack } from "@/components/transactions/InboxList";
import { SubscriptionTile } from "@/components/transactions/SubscriptionTile";
import { formatMonthName, formatSigned } from "@/components/transactions/labels";
import { TransactionList } from "@/components/transactions/TransactionList";
import { Card, cx, focusRing, LinkRow, LinkRows } from "@/components/ui";

/** Newest transactions of the month shown on the tab; the rest is one tap away. */
const PREVIEW_ROWS = 4;

// Umsätze tab (layout A, chosen by Edu): the search field, the inbox as one
// card on a stack, the month's newest transactions with "Alle anzeigen",
// the subscriptions tile, then bank, rules and merchant names as rows.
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
  const [inbox, list, budgetMonth, chain, any, user, bank, ruleCount, subs, ownNames] = await Promise.all([
    loadInbox(household.id),
    loadMonthTransactions(household.id, year, month),
    getMonth(household.id, year, month),
    loadMonthChain(household.id, household.carryOver),
    hasTransactions(household.id),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { isGuest: true } }),
    // Only members allowed to use bank sync get anything back here.
    canEdit ? loadBankStatus() : Promise.resolve({ enabled: false as const }),
    countRules(household.id),
    loadSubscriptions(household.id),
    countMerchantNames(household.id),
  ]);
  const columns = budgetMonth
    ? await prisma.expenseColumn.findMany({
        where: { monthId: budgetMonth.id },
        select: { id: true, name: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      })
    : null;
  const isGuest = Boolean(user?.isGuest);
  // Net of what counts (EUR, like the plan): ignored rows stay out.
  const netCents = list.reduce(
    (sum, t) => (t.ignored || t.currency !== "EUR" ? sum : sum + Math.round(t.amount * 100)),
    0,
  );
  const net = netCents / 100;

  return (
    <div className="mx-auto max-w-[640px]">
      <AppHeader
        tool={
          <MonthChip
            year={year}
            today={{ year: now.getFullYear(), month: now.getMonth() + 1 }}
            month={month}
            maxYear={max.year}
            maxMonth={max.month}
            generatedKeys={Array.from(chain.keys())}
          />
        }
      />
      <div className="mx-1 mt-6 flex items-center justify-between gap-3">
        <h1 className="text-title">Umsätze</h1>
        {canEdit && <AddTransactionButton />}
      </div>

      {!any ? (
        <>
          {bank.enabled && <BankSync connections={bank.connections} hasCredential={bank.hasCredential} />}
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
        </>
      ) : (
        <>
          <Link
            href="/dashboard/umsaetze/suche"
            className={cx(
              "mt-4 flex min-h-13 items-center gap-2.5 rounded-field border border-line bg-surface px-3.5 text-body text-muted",
              "hover:border-ink",
              focusRing,
            )}
          >
            <IconSearch className="h-5 w-5 shrink-0" />
            Händler, Zweck oder Betrag suchen
          </Link>

          {inbox.total > 0 && <InboxStack items={inbox.items} total={inbox.total} readOnly={!canEdit} />}

          <section aria-labelledby="list-heading" className="mt-6">
            <div className="mx-1 mb-2.5 flex items-baseline justify-between gap-3">
              <h2 id="list-heading" className="text-section">
                {formatMonthName(month)}
              </h2>
              {list.length > 0 && (
                <span className="text-callout text-muted tabular-nums">
                  <span className="sr-only">Summe </span>
                  {formatSigned(net, "EUR")}
                </span>
              )}
            </div>
            {list.length > 0 ? (
              <TransactionList
                items={list.slice(0, PREVIEW_ROWS)}
                year={year}
                month={month}
                columns={columns}
                readOnly={!canEdit}
                footer={
                  list.length > PREVIEW_ROWS && (
                    <div className="mx-2 mt-1 border-t border-line pt-1">
                      <Link
                        href={`/dashboard/umsaetze/alle${monthQuery({ year, month })}`}
                        className={cx(
                          "-mx-2 flex min-h-12 items-center justify-center gap-1 rounded-tile",
                          "text-body font-semibold text-accent hover:bg-sunken",
                          focusRing,
                        )}
                      >
                        Alle {list.length} Umsätze
                        <IconChevronRight className="h-5 w-5" />
                      </Link>
                    </div>
                  )
                }
              />
            ) : (
              <Card className="text-callout text-muted">
                {inbox.total > 0
                  ? "Noch nichts zugeordnet. Was du oben zuordnest, erscheint hier."
                  : "In diesem Monat gibt es keine Umsätze."}
              </Card>
            )}
          </section>

          {subs.length > 0 && (
            <SubscriptionTile subs={subs} monthlyCents={subscriptionTotals(subs).monthly} />
          )}

          <LinkRows className="mt-4">
            {bank.enabled &&
              (bank.connections.length === 0 ? (
                <LinkRow href="/dashboard/umsaetze/bank" icon={<IconBank />}>
                  Bank verbinden
                </LinkRow>
              ) : (
                bank.connections.map((c) => (
                  <LinkRow
                    key={c.id}
                    href="/dashboard/umsaetze/bank"
                    icon={<IconBank />}
                    tone={c.state.kind === "active" ? "default" : "warning"}
                  >
                    {c.summary}
                  </LinkRow>
                ))
              ))}
            <LinkRow href="/dashboard/umsaetze/regeln" icon={<IconList className="h-5 w-5" />}>
              Regeln · {ruleCount}
            </LinkRow>
            <LinkRow href={`/dashboard/umsaetze/haendler${monthQuery({ year, month })}`} icon={<IconPencil className="h-5 w-5" />}>
              Händlernamen{ownNames > 0 ? ` · ${ownNames}` : ""}
            </LinkRow>
          </LinkRows>
        </>
      )}
    </div>
  );
}
