import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { auth } from "@/auth";
import { freeAmountPer } from "@/lib/free-amount";
import { getSessionUser } from "@/lib/user";
import { getActiveHousehold } from "@/lib/household";
import {
  columnPlan,
  getMonth,
  isMonthAfter,
  loadMonthChain,
  loadMonthView,
  maxSelectableMonth,
  monthKey,
  templateHasEntries,
} from "@/lib/month";
import {
  daysLeftInMonth,
  monthQuery,
  parseMonthParams,
} from "@/lib/month-params";
import {
  hasTransactions,
  loadInbox,
  loadMonthActuals,
} from "@/lib/transactions";
import { balanceLeft, moneyLeft } from "@/lib/forecast";
import { loadBalanceBasis, type BalanceBasis } from "@/lib/balance-left-db";
import { prisma } from "@/lib/prisma";
import { loadBankStatus } from "@/lib/bank/actions";
import { daysInMonth } from "@/lib/estimate";
import {
  balanceBar,
  freePercent,
  moneyLeftBar,
  startRows,
} from "@/lib/start-rows";
import { berlinToday } from "@/lib/entry-pill";
import { EmptyMonthTile } from "@/components/EmptyMonthTile";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { IconHome } from "@/components/icons";
import {
  HeldIncomeNote,
  MoneyLeftHero,
  MoneyLeftRows,
} from "@/components/start/MoneyLeft";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { Card, cx, focusRing, LinkRow, LinkRows } from "@/components/ui";
import { formatEuro } from "@/lib/format";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });

// Start: what really stays this month (hero card), the transactions to
// review, and what each category takes. Editing happens in Budget/Umsätze.
export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const now = new Date();
  const selected = parseMonthParams(await searchParams, now);
  const { year, month } = selected;
  const max = maxSelectableMonth();
  if (isMonthAfter(year, month, max)) redirect(`/dashboard${monthQuery(max)}`);

  const [household, user] = await Promise.all([
    getActiveHousehold(session.user.id),
    getSessionUser(),
  ]);
  const [budgetMonth, chain, hasTemplate] = await Promise.all([
    getMonth(household.id, year, month),
    loadMonthChain(household.id, household.carryOver),
    templateHasEntries(household.id),
  ]);
  // The running month with bank data counts from the account balance.
  const running =
    berlinToday(now).slice(0, 7) ===
    `${year}-${String(month).padStart(2, "0")}`;
  const [view, actuals, inbox, active, basis] = await Promise.all([
    budgetMonth ? loadMonthView(budgetMonth.id) : null,
    budgetMonth ? loadMonthActuals(budgetMonth.id) : null,
    loadInbox(household.id, 1),
    hasTransactions(household.id),
    budgetMonth && running
      ? loadBalanceBasis(prisma, household.id, budgetMonth.id, selected)
      : null,
  ]);
  const comp = chain.get(monthKey(year, month));
  const generatedKeys = Array.from(chain.keys());

  const header = (
    <AppHeader
      tool={
        <MonthChip
          year={year}
          today={{ year: now.getFullYear(), month: now.getMonth() + 1 }}
          month={month}
          maxYear={max.year}
          maxMonth={max.month}
          generatedKeys={generatedKeys}
        />
      }
    />
  );

  // A household without any month and an empty template has never been set
  // up: show the three onboarding steps instead of an empty ring.
  if (generatedKeys.length === 0 && !hasTemplate) {
    return (
      <div className="mx-auto max-w-[640px]">
        {header}
        <Onboarding
          canInvite={household.role === "OWNER"}
          canConnectBank={(await loadBankStatus()).enabled}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1100px]">
      {header}
      <h1 className="sr-only">
        Übersicht {monthName.format(new Date(year, month - 1))} {year}
      </h1>

      {!budgetMonth || !view || !comp ? (
        <ReadOnlyScope readOnly={household.role === "VIEWER"}>
          <div className="mt-6">
            <EmptyMonthTile
              householdId={household.id}
              year={year}
              month={month}
            />
          </div>
        </ReadOnlyScope>
      ) : (
        <StartBody
          monthId={budgetMonth.id}
          readOnly={household.role === "VIEWER"}
          selected={selected}
          view={view}
          comp={comp}
          actuals={actuals}
          active={active}
          basis={active ? basis : null}
          inbox={inbox}
          freeAmountPeriod={user?.freeAmountPeriod ?? "DAY"}
          now={now}
        />
      )}
    </div>
  );
}

type View = NonNullable<Awaited<ReturnType<typeof loadMonthView>>>;
type Comp = NonNullable<
  ReturnType<Awaited<ReturnType<typeof loadMonthChain>>["get"]>
>;

/**
 * The month at a glance (Edu's pick, 2026-12-18): what REALLY stays this
 * month in the hero card, then one row per category and the Rücklagen with
 * what each takes. The hero is `moneyLeft`, the same number as the Budget
 * head (Edu, 2026-12-19): every category, Richtwerte too, counts the larger
 * of plan and actual, no projection. Without bank data everything is the plan.
 */
function StartBody({
  monthId,
  readOnly,
  selected,
  view,
  comp,
  actuals,
  active,
  basis,
  inbox,
  freeAmountPeriod,
  now,
}: {
  monthId: string;
  readOnly: boolean;
  selected: { year: number; month: number };
  view: View;
  comp: Comp;
  actuals: Awaited<ReturnType<typeof loadMonthActuals>> | null;
  active: boolean;
  /** Running month with a bank balance: the hero counts from the account. */
  basis: BalanceBasis | null;
  inbox: Awaited<ReturnType<typeof loadInbox>>;
  freeAmountPeriod: Parameters<typeof freeAmountPer>[2];
  now: Date;
}) {
  const daysLeft = daysLeftInMonth(selected, now);
  const monthInfo = {
    ...selected,
    days: daysInMonth(selected.year, selected.month),
    daysLeft,
  };
  const columns = view.columns.map((c) => ({
    ...c,
    plan: columnPlan(c),
    actual: actuals?.byColumn[c.id] ?? 0,
  }));
  const left = moneyLeft({
    carry: comp.carry,
    incomeEntries: view.income,
    actualIncome: actuals?.income ?? 0,
    columns,
    planRuecklagen: comp.ruecklagen,
    actualRuecklagen: actuals?.ruecklagen ?? 0,
  });
  const account = basis
    ? balanceLeft({
        balance: basis.balance,
        held: basis.held,
        columns,
        planRuecklagen: comp.ruecklagen,
        actualRuecklagen: actuals?.ruecklagen ?? 0,
      })
    : null;
  const free = account ? account.free : active ? left.free : comp.restbetrag;
  const income = active ? left.income : comp.income;
  const rows = startRows({
    columns,
    reserves: { plan: comp.ruecklagen, actual: actuals?.ruecklagen ?? 0 },
    active,
    fromBalance: account !== null,
    month: monthInfo,
    today: new Date(`${berlinToday(now)}T00:00:00Z`),
  });
  const columnOptions = view.columns.map((c) => ({
    id: c.id,
    name: c.name,
    emoji: c.emoji,
  }));
  const nextName = monthName.format(new Date(selected.year, selected.month));
  const budgetHref = `/dashboard/budget${monthQuery(selected)}`;
  const name = monthName.format(new Date(selected.year, selected.month - 1));

  return (
    <div className="mt-7 lg:mt-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
      <div>
        <MoneyLeftHero
          label={
            active ? `Wirklich übrig im ${name}` : `Laut Plan übrig im ${name}`
          }
          free={free}
          income={income}
          percent={freePercent(free, income)}
          perPeriod={freeAmountPer(free, daysLeft, freeAmountPeriod)}
          daysLeft={daysLeft}
          bar={
            account
              ? balanceBar(rows, account.balance - account.held)
              : moneyLeftBar(rows, income)
          }
          account={account ?? undefined}
        />
        {account && account.held > 0 && (
          <HeldIncomeNote amount={account.held} monthName={nextName} />
        )}
        <InboxTeaser items={inbox.items} total={inbox.total} />
      </div>
      <section aria-label="Was den Monat kostet" className="mt-8 lg:mt-0">
        {account && (
          <h2 className="mb-2 flex justify-between px-1 text-caption font-bold tracking-[0.1em] text-muted uppercase tabular-nums">
            <span>Geht noch raus</span>
            <span>{formatEuro(account.open)}</span>
          </h2>
        )}
        <ReadOnlyScope readOnly={readOnly}>
          <MoneyLeftRows
            showOpen={account !== null}
            rows={rows}
            href={(row) =>
              row.kind === "reserve"
                ? budgetHref
                : `${budgetHref}#spalte-${row.id}`
            }
            sheet={(row) => {
              const column = view.columns.find((c) => c.id === row.id);
              if (row.kind === "reserve" || !column) return null;
              return {
                monthId,
                column,
                plan: columnPlan(column),
                actual: actuals ? (actuals.byColumn[column.id] ?? 0) : undefined,
                income: comp.income,
                tracking: { month: selected, today: berlinToday(now), active },
                columns: columnOptions,
              };
            }}
          />
        </ReadOnlyScope>
      </section>
    </div>
  );
}

/**
 * One row that says how many transactions wait for review (simplify S2): the
 * cards to sort them live in Umsätze only, so Start does not repeat them.
 * Hidden when nothing waits.
 */
function InboxTeaser({
  items,
  total,
}: {
  items: Awaited<ReturnType<typeof loadInbox>>["items"];
  total: number;
}) {
  if (total === 0) return null;
  const first = items[0];
  const others = total - 1;
  return (
    <LinkRows className="mt-5">
      <LinkRow
        href="/dashboard/umsaetze/pruefen"
        icon={
          <span className="grid h-8 min-w-8 place-items-center rounded-full bg-accent px-2 text-caption font-bold text-on-accent tabular-nums">
            {total}
          </span>
        }
      >
        <span className="block font-semibold">
          {total === 1 ? "1 Umsatz prüfen" : `${total} Umsätze prüfen`}
        </span>
        {first && (
          <span className="block truncate text-caption text-muted">
            {first.title}
            {others > 0 &&
              ` und ${others} ${others === 1 ? "weiterer" : "weitere"}`}
          </span>
        )}
      </LinkRow>
    </LinkRows>
  );
}

// Bank sync is the only way bookings come in (CSV import left the visible
// app, review 2026-12-21), so "Bank verbinden" is a step only for members
// who may use it.
function Onboarding({ canInvite, canConnectBank }: { canInvite: boolean; canConnectBank: boolean }) {
  const steps = [
    { href: "/dashboard/einrichten", title: "Plan anlegen", hint: "Einnahmen und Kategorien festlegen" },
    ...(canConnectBank
      ? [{ href: "/dashboard/umsaetze/bank", title: "Bank verbinden", hint: "Umsätze kommen dann von selbst" }]
      : []),
    {
      href: canInvite ? "/dashboard/haushalt?einladen=1" : "/dashboard/haushalt",
      title: "Mitglieder einladen",
      hint: "Link per Messenger teilen, Rolle wählen",
    },
  ];
  return (
    <Card padding="lg" className="mt-6">
      <span
        aria-hidden
        className="grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-on-accent"
      >
        <IconHome className="h-7 w-7" />
      </span>
      <h1 className="mt-4 text-headline">Euer Haushalt ist bereit</h1>
      <p className="mt-1.5 text-body text-muted">
        {steps.length === 3 ? "Drei" : "Zwei"} Schritte, dann zeigt Monatsblick, was euch jeden Monat bleibt.
      </p>
      <ol className="mt-5 flex flex-col gap-2">
        {steps.map((step, i) => (
          <Step key={step.href} n={i + 1} {...step} current={i === 0} />
        ))}
      </ol>
    </Card>
  );
}

function Step({
  n,
  href,
  title,
  hint,
  current = false,
}: {
  n: number;
  href: string;
  title: string;
  hint: ReactNode;
  current?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className={cx(
          "flex min-h-16 items-center gap-3.5 rounded-tile bg-sunken px-3.5 py-2",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-line",
          focusRing,
        )}
      >
        <span
          aria-hidden
          className={cx(
            "grid h-8 w-8 shrink-0 place-items-center rounded-full text-callout font-extrabold tabular-nums",
            current ? "bg-accent text-on-accent" : "border-2 border-line",
          )}
        >
          {n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-bold">{title}</span>
          <span className="block text-caption text-muted">{hint}</span>
        </span>
      </Link>
    </li>
  );
}
