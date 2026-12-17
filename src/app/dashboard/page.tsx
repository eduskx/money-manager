import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { auth } from "@/auth";
import { formatEuro } from "@/lib/format";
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
import { dueItems, monthForecast, type DueItem } from "@/lib/forecast";
import { berlinToday } from "@/lib/entry-pill";
import { ImportTemplateTile } from "@/components/ImportTemplateTile";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { IconChevronRight, IconHome } from "@/components/icons";
import { AppHeader } from "@/components/shell/AppHeader";
import { columnStatus } from "@/components/budget/column-status";
import { MonthChip } from "@/components/shell/MonthChip";
import { Card, cx, focusRing, LinkRow, LinkRows, ProgressBar, ProgressRing, StatTile } from "@/components/ui";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });

// Start (prototype C): one number up top. The ring shows how much of the
// income is already planned, its centre what stays free this month. Below
// it the key figures, the first transaction to review, and plan against
// actual per expense column. Editing happens in the Budget and Umsätze tabs.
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
            <ImportTemplateTile year={year} month={month} />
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
 * The month at a glance. With bank data (`active`) the ring is honest:
 * money that came in or is still expected, minus what was spent and what
 * the plan still has to pay (monthForecast). Without bank data it shows
 * the plan, as before.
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
  const forecast = monthForecast({
    carry: comp.carry,
    planIncome: comp.income - comp.carry,
    actualIncome: actuals?.income ?? 0,
    columns: view.columns.map((c) => ({ plan: columnPlan(c), actual: actuals?.byColumn[c.id] ?? 0 })),
    planRuecklagen: comp.ruecklagen,
    actualRuecklagen: actuals?.ruecklagen ?? 0,
  });
  const free = active ? forecast.free : comp.restbetrag;
  const income = active ? forecast.expectedIncome : comp.income;
  const committed = active ? forecast.committed : comp.ausgaben + comp.ruecklagen;
  const due = active
    ? dueItems(
        [...view.ruecklagen, ...view.columns.flatMap((c) => (c.budgetLimit === null ? c.entries : []))],
        selected,
        new Date(`${berlinToday(now)}T00:00:00Z`),
      )
    : [];

  return (
        <div className="lg:mt-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
          <section aria-label="Monat auf einen Blick" className="lg:rounded-card lg:bg-surface lg:p-6">
            <Hero
              income={income}
              planned={committed}
              free={free}
              perPeriod={freeAmountPer(free, daysLeftInMonth(selected, now), freeAmountPeriod)}
            />
            {active && (
              <p className="mt-2 text-center text-caption text-muted">nach allen offenen Zahlungen</p>
            )}
            <div className="mt-5 grid grid-cols-3 gap-2">
              {active ? (
                <StatTile label="Eingegangen" value={formatEuro(forecast.received)} className="lg:bg-sunken" />
              ) : (
                <StatTile label="Einnahmen" value={formatEuro(comp.income)} className="lg:bg-sunken" />
              )}
              <StatTile label="Ausgegeben" value={formatEuro(actuals?.expenses ?? 0)} className="lg:bg-sunken" />
              {active ? (
                <StatTile label="Noch offen" value={formatEuro(forecast.open)} className="lg:bg-sunken" />
              ) : (
                <StatTile
                  label="Verplant"
                  value={comp.income > 0 ? `${Math.round(((comp.ausgaben + comp.ruecklagen) / comp.income) * 100)} %` : "–"}
                  className="lg:bg-sunken"
                />
              )}
            </div>
            <InboxTeaser items={inbox.items} total={inbox.total} />
            <DueSoon items={due} href={`/dashboard/budget${monthQuery(selected)}`} />
          </section>

          {START_VARIANT === "B" ? (
            <LinkRows className="mt-6 lg:mt-0">
              <LinkRow href={`/dashboard/budget${monthQuery(selected)}`}>Budget ansehen</LinkRow>
            </LinkRows>
          ) : (
          <section aria-labelledby="plan-heading" className="mt-6 lg:mt-0">
            <h2 id="plan-heading" className="mx-1 mb-3 text-section lg:sr-only">
              Plan und Ist
            </h2>
            <Card padding="lg" className="flex flex-col gap-4">
              {view.columns.map((c) => (
                <PlanRow
                  key={c.id}
                  name={c.name}
                  plan={columnPlan(c)}
                  actual={actuals?.byColumn[c.id] ?? 0}
                />
              ))}
              {comp.ruecklagen > 0 && (
                <ReserveRow plan={comp.ruecklagen} actual={actuals?.ruecklagen ?? 0} />
              )}
              <Link
                href={`/dashboard/budget${monthQuery(selected)}`}
                className={cx(
                  "-mx-2 -mb-2 flex min-h-11 items-center justify-between rounded-field px-2 text-callout font-semibold text-accent",
                  "hover:bg-sunken",
                  focusRing,
                )}
              >
                Im Budget bearbeiten
                <IconChevronRight className="h-5 w-5" />
              </Link>
            </Card>
          </section>
          )}
        </div>
  );
}

/**
 * Plan items still to pay, overdue first (mock S, 2026-12-17). Three rows,
 * the rest behind "Alle N" in the Budget. Hidden when nothing is due.
 */
function DueSoon({ items, href }: { items: DueItem[]; href: string }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-5">
      <div className="mx-1 mb-2 flex items-center justify-between">
        <h2 className="text-body font-bold">Demnächst fällig</h2>
        {items.length > 3 && (
          <Link
            href={href}
            className={cx("flex min-h-11 items-center rounded-field px-2 text-callout font-semibold text-accent hover:bg-sunken", focusRing)}
          >
            Alle {items.length}
          </Link>
        )}
      </div>
      <Card padding="none" className="flex flex-col divide-y divide-line px-[18px] py-1">
        {items.slice(0, 3).map((item) => (
          <DueRow key={item.id} item={item} />
        ))}
      </Card>
    </div>
  );
}

function DueRow({ item }: { item: DueItem }) {
  const overdue = item.status === "overdue";
  return (
    <div className="flex min-w-0 items-center gap-3 py-2.5">
      <span
        aria-hidden
        className={cx(
          "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-micro font-extrabold",
          overdue ? "border-warning text-warning" : "border-faint",
        )}
      >
        {overdue ? "!" : null}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-body">{item.label}</div>
        <div className={cx("text-caption", overdue ? "text-warning" : "text-muted")}>
          {overdue ? `überfällig seit dem ${item.dueDay}.` : `fällig am ${item.dueDay}.`}
        </div>
      </div>
      <span className="shrink-0 text-body tabular-nums">{formatEuro(item.open)}</span>
    </div>
  );
}

function Hero({
  income,
  planned,
  free,
  perPeriod,
}: {
  income: number;
  planned: number;
  free: number;
  perPeriod: ReturnType<typeof freeAmountPer>;
}) {
  const over = free < 0;
  return (
    <ProgressRing value={planned} max={income} label="Anteil der Einnahmen, der verplant ist" className="mt-5 lg:mt-0">
      <span className="text-caption font-medium text-muted">{over ? "über Plan" : "noch frei"}</span>
      <span className={cx("mt-0.5 text-display tabular-nums", over && "text-warning")}>
        {formatEuro(over ? -free : free)}
      </span>
      {!over && perPeriod && (
        <span className="mt-1 text-caption text-muted tabular-nums">
          ≈ {formatEuro(perPeriod.amount)} / {perPeriod.unit}
        </span>
      )}
    </ProgressRing>
  );
}

/**
 * Plan against actual for one column (prototype C): the bar fills with
 * what was spent, the right side says what is left or how far over. Over
 * plan is amber, never red.
 */
const START_VARIANT = process.env.NEXT_PUBLIC_START_VARIANT === "B" ? "B" : "A";

function PlanRow({ name, plan, actual }: { name: string; plan: number; actual: number }) {
  // Same words as the Budget tiles ("x € frei", "x € drüber", "Noch kein Plan").
  const status = columnStatus({ plan, actual, income: 0 });
  const over = actual > plan;
  const rest = status.text;
  return (
    <div>
      <div className="flex justify-between gap-3 text-callout">
        <span className="min-w-0 truncate font-semibold">{name}</span>
        <span className={cx("shrink-0 tabular-nums", status.toneClass, over && "font-semibold")}>{rest}</span>
      </div>
      <ProgressBar
        value={actual}
        max={plan}
        label={name}
        valueText={`${formatEuro(actual)} von ${formatEuro(plan)} ausgegeben, ${rest}`}
        className="mt-2"
      />
    </div>
  );
}

/**
 * Rücklagen are no spending budget: a bar "x € übrig" made it look like money
 * left to spend. So they get a plain line that says where the number comes
 * from (the Rücklagen in the budget plan) with the actual amount next to it.
 */
function ReserveRow({ plan, actual }: { plan: number; actual: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3.5 text-callout">
      <div className="min-w-0">
        <div className="font-semibold">Rücklagen</div>
        <div className="text-caption text-faint">zurückgelegt</div>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <div className="font-semibold">{formatEuro(actual)}</div>
        <div className="text-caption text-muted">von {formatEuro(plan)}</div>
      </div>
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
        <Step n={1} href="/dashboard/vorlage" title="Plan anlegen" hint="Einnahmen und Kategorien festlegen" current />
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
