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
import { daysLeftInMonth, monthQuery, parseMonthParams } from "@/lib/month-params";
import { hasTransactions, loadInbox, loadMonthActuals } from "@/lib/transactions";
import { monthForecast } from "@/lib/forecast";
import { daysInMonth, expectedSpend } from "@/lib/estimate";
import { freePercent, moneyLeftBar, startRows } from "@/lib/start-rows";
import { berlinToday } from "@/lib/entry-pill";
import { EmptyMonthTile } from "@/components/EmptyMonthTile";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { IconHome } from "@/components/icons";
import { MoneyLeftHero, MoneyLeftRows } from "@/components/start/MoneyLeft";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { Card, cx, focusRing, LinkRow, LinkRows } from "@/components/ui";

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

  const [household, user] = await Promise.all([getActiveHousehold(session.user.id), getSessionUser()]);
  const [budgetMonth, chain, hasTemplate] = await Promise.all([
    getMonth(household.id, year, month),
    loadMonthChain(household.id, household.carryOver),
    templateHasEntries(household.id),
  ]);
  const [view, actuals, inbox, active] = await Promise.all([
    budgetMonth ? loadMonthView(budgetMonth.id) : null,
    budgetMonth ? loadMonthActuals(budgetMonth.id) : null,
    loadInbox(household.id, 1),
    hasTransactions(household.id),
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
        <Onboarding canInvite={household.role === "OWNER"} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1100px]">
      {header}
      <h1 className="sr-only">Übersicht {monthName.format(new Date(year, month - 1))} {year}</h1>

      {!view || !comp ? (
        <ReadOnlyScope readOnly={household.role === "VIEWER"}>
          <div className="mt-6">
            <EmptyMonthTile householdId={household.id} year={year} month={month} />
          </div>
        </ReadOnlyScope>
      ) : (
        <StartBody
          selected={selected}
          view={view}
          comp={comp}
          actuals={actuals}
          active={active}
          inbox={inbox}
          freeAmountPeriod={user?.freeAmountPeriod ?? "DAY"}
          now={now}
        />
      )}
    </div>
  );
}

type View = NonNullable<Awaited<ReturnType<typeof loadMonthView>>>;
type Comp = NonNullable<ReturnType<Awaited<ReturnType<typeof loadMonthChain>>["get"]>>;

/**
 * The month at a glance (Edu's pick, 2026-12-18): what REALLY stays this
 * month in the hero card, then one row per category and the Rücklagen with
 * what each takes. Fixed categories count the larger of plan and actual,
 * Richtwerte what was spent plus the Richtwert for the days left
 * (expectedSpend). Without bank data everything is the plan.
 */
function StartBody({
  selected,
  view,
  comp,
  actuals,
  active,
  inbox,
  freeAmountPeriod,
  now,
}: {
  selected: { year: number; month: number };
  view: View;
  comp: Comp;
  actuals: Awaited<ReturnType<typeof loadMonthActuals>> | null;
  active: boolean;
  inbox: Awaited<ReturnType<typeof loadInbox>>;
  freeAmountPeriod: Parameters<typeof freeAmountPer>[2];
  now: Date;
}) {
  const daysLeft = daysLeftInMonth(selected, now);
  const monthInfo = { ...selected, days: daysInMonth(selected.year, selected.month), daysLeft };
  const columns = view.columns.map((c) => ({
    ...c,
    plan: columnPlan(c),
    actual: actuals?.byColumn[c.id] ?? 0,
  }));
  const forecast = monthForecast({
    carry: comp.carry,
    planIncome: comp.income - comp.carry,
    actualIncome: actuals?.income ?? 0,
    columns: columns.map((c) => ({
      plan: c.plan,
      actual: c.actual,
      expected: c.budgetLimit !== null ? expectedSpend(c, c.actual, monthInfo) : undefined,
    })),
    planRuecklagen: comp.ruecklagen,
    actualRuecklagen: actuals?.ruecklagen ?? 0,
  });
  const free = active ? forecast.free : comp.restbetrag;
  const income = active ? forecast.expectedIncome : comp.income;
  const rows = startRows({
    columns,
    reserves: { plan: comp.ruecklagen, actual: actuals?.ruecklagen ?? 0 },
    active,
    month: monthInfo,
    today: new Date(`${berlinToday(now)}T00:00:00Z`),
  });
  const budgetHref = `/dashboard/budget${monthQuery(selected)}`;
  const name = monthName.format(new Date(selected.year, selected.month - 1));

  return (
    <div className="mt-7 lg:mt-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
      <div>
        <MoneyLeftHero
          label={active ? `Wirklich übrig im ${name}` : `Laut Plan übrig im ${name}`}
          free={free}
          income={income}
          percent={freePercent(free, income)}
          perPeriod={freeAmountPer(free, daysLeft, freeAmountPeriod)}
          daysLeft={daysLeft}
          bar={moneyLeftBar(rows, income)}
        />
        <InboxTeaser items={inbox.items} total={inbox.total} />
      </div>
      <section aria-label="Was den Monat kostet" className="mt-8 lg:mt-0">
        <MoneyLeftRows
          rows={rows}
          href={(row) => (row.kind === "reserve" ? budgetHref : `${budgetHref}#spalte-${row.id}`)}
        />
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
        <span className="block font-semibold">{total === 1 ? "1 Umsatz prüfen" : `${total} Umsätze prüfen`}</span>
        {first && (
          <span className="block truncate text-caption text-muted">
            {first.title}
            {others > 0 && ` und ${others} ${others === 1 ? "weiterer" : "weitere"}`}
          </span>
        )}
      </LinkRow>
    </LinkRows>
  );
}

function Onboarding({ canInvite }: { canInvite: boolean }) {
  return (
    <Card padding="lg" className="mt-6">
      <span aria-hidden className="grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-on-accent">
        <IconHome className="h-7 w-7" />
      </span>
      <h1 className="mt-4 text-headline">Euer Haushalt ist bereit</h1>
      <p className="mt-1.5 text-body text-muted">
        Drei Schritte, dann zeigt Monatsblick, was euch jeden Monat bleibt.
      </p>
      <ol className="mt-5 flex flex-col gap-2">
        <Step n={1} href="/dashboard/einrichten" title="Plan anlegen" hint="Einnahmen und Kategorien festlegen" current />
        <Step n={2} href="/dashboard/umsaetze" title="Umsätze holen" hint="CSV-Export deiner Bank importieren" />
        <Step
          n={3}
          href={canInvite ? "/dashboard/haushalt?einladen=1" : "/dashboard/haushalt"}
          title="Mitglieder einladen"
          hint="Link per Messenger teilen, Rolle wählen"
        />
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
