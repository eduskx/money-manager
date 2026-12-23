import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { auth } from "@/auth";
import { deleteAllMonths, deleteCurrentMonth } from "@/lib/actions";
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
  previousMonth,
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
import { loadColumnSuggestions } from "@/lib/column-suggestions";
import { loadBankStatus } from "@/lib/bank/actions";
import { fillDueMonths, fillsItselfOn } from "@/lib/month-autofill";
import { daysInMonth } from "@/lib/estimate";
import { loadWeekPlans } from "@/lib/week-plan-db";
import type { WeekPlan } from "@/lib/week-plan";
import { balanceBar, freePercent, moneyLeftBar, startRows } from "@/lib/start-rows";
import { stillToGo } from "@/lib/still-to-go";
import { categoryIcon } from "@/components/budget/column-status";
import { StillToGoButton } from "@/components/start/StillToGo";
import { berlinToday } from "@/lib/entry-pill";
import { loadAccountOptions } from "@/lib/tagesgeld";
import { BudgetBoard } from "@/components/BudgetBoard";
import { AutofillNote } from "@/components/budget/AutofillNote";
import type { CarryOut } from "@/components/budget/CarryOutRow";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EmptyMonthTile } from "@/components/EmptyMonthTile";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { IconHome } from "@/components/icons";
import { HeldIncomeNote, MoneyLeftHero } from "@/components/start/MoneyLeft";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { Card, cx, focusRing, LinkRow, LinkRows } from "@/components/ui";
import { sectionLabels, type SectionLabels } from "@/lib/section-labels";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });
const monthYear = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  year: "numeric",
});

const DELETE_CLASS =
  "rounded-md px-2 py-1.5 font-medium text-muted transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-400";

/**
 * The Monat tab: Start and Budget in one place (Edu's pick C, 2026-12-21).
 * The hero says what really stays this month, then the transactions to
 * review, the section "Monat" (Einnahmen and Rücklagen tiles, what carries into
 * the next month) and the categories as ring tiles. Every row and tile opens
 * its sheet right here. The month comes from the chip (?y=&m=).
 */
export default async function MonthPage({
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
  const labels = sectionLabels(household);
  const readOnly = household.role === "VIEWER";
  // The running month (near its end also the next one) fills itself.
  if (!readOnly) {
    await fillDueMonths({ householdId: household.id, userId: session.user.id }, household.autoMonthUntil, now);
  }
  const [budgetMonth, chain, hasTemplate] = await Promise.all([
    getMonth(household.id, year, month),
    loadMonthChain(household.id, household.carryOver),
    templateHasEntries(household.id),
  ]);
  // The running month with bank data counts from the account balance.
  const running =
    berlinToday(now).slice(0, 7) ===
    `${year}-${String(month).padStart(2, "0")}`;
  const [view, actuals, inbox, active, basis, savingsAccounts, suggestions, plannedWeeks] =
    await Promise.all([
      budgetMonth ? loadMonthView(budgetMonth.id) : null,
      budgetMonth ? loadMonthActuals(budgetMonth.id) : null,
      loadInbox(household.id, 1),
      hasTransactions(household.id),
      budgetMonth && running
        ? loadBalanceBasis(prisma, household.id, budgetMonth.id, selected)
        : null,
      loadAccountOptions(household.id),
      budgetMonth && running && !readOnly
        ? loadColumnSuggestions(household.id, budgetMonth.id, now)
        : undefined,
      budgetMonth && running
        ? loadWeekPlans(prisma, budgetMonth.id, selected, berlinToday(now))
        : {},
    ]);
  // Without bank data nothing says what a week has already cost.
  const weekPlans = active ? plannedWeeks : {};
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
  // up: show the onboarding steps instead of an empty month.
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

  // "Geht in den ‹Monat›" (Edu's pick B, 2026-12-21): the next existing month
  // whose carry comes from this one; the value set by hand is stored there.
  const nextKey = budgetMonth
    ? [...chain.entries()].find(
        ([, c]) => c.carryFrom?.year === year && c.carryFrom?.month === month,
      )
    : undefined;
  const nextMonth = nextKey
    ? await prisma.month.findFirst({
        where: {
          householdId: household.id,
          isTemplate: false,
          year: Number(nextKey[0].split("-")[0]),
          month: Number(nextKey[0].split("-")[1]),
        },
        select: { id: true, year: true, month: true },
      })
    : null;
  const carryOut: CarryOut | null =
    nextKey && nextMonth
      ? {
          nextMonthId: nextMonth.id,
          nextName: (nextMonth.year === year ? monthName : monthYear).format(
            new Date(nextMonth.year as number, (nextMonth.month as number) - 1),
          ),
          amount: nextKey[1].carry,
          computed: nextKey[1].carryComputed,
        }
      : null;

  return (
    <div className="mx-auto w-full max-w-[1100px]">
      {header}
      <h1 className="sr-only">
        {monthYear.format(new Date(year, month - 1))}
      </h1>

      {!budgetMonth || !view || !comp ? (
        <ReadOnlyScope readOnly={readOnly}>
          <div className="mt-6">
            <EmptyMonthTile
              householdId={household.id}
              labels={labels}
              year={year}
              month={month}
              fillsOn={fillsItselfOn(selected, household.autoMonthUntil, berlinToday(now))}
            />
          </div>
        </ReadOnlyScope>
      ) : (
        <>
          {comp.beforeStart && (
            <p className="mt-5 rounded-card bg-sunken px-4 py-3 text-callout">
              <b>Vor deinem Start.</b> {monthName.format(new Date(year, month - 1))}{" "}
              zählt nicht mit und ändert nichts an späteren Monaten. Ansehen oder
              löschen kannst du ihn trotzdem.
            </p>
          )}
          <ReadOnlyScope readOnly={readOnly}>
            <div className={cx("mt-7 lg:mt-6", comp.beforeStart && "opacity-75")}>
              <BudgetBoard
                monthId={budgetMonth.id}
                labels={labels}
                installmentEmoji={household.installmentEmoji}
                view={view}
                totals={comp}
                carry={comp.hasPrev ? comp.carry : null}
                carryLabel={carryLabel(comp, year, month)}
                actuals={actuals ?? undefined}
                tracking={{ month: selected, today: berlinToday(now), active }}
                savingsAccounts={savingsAccounts}
                carryOut={carryOut}
                suggestions={suggestions}
                weekPlans={weekPlans}
                head={
                  <MonthHead
                    labels={labels}
                    selected={selected}
                    view={view}
                    comp={comp}
                    actuals={actuals}
                    active={active}
                    running={running}
                    basis={active ? basis : null}
                    inbox={inbox}
                    weekPlans={weekPlans}
                    freeAmountPeriod={user?.freeAmountPeriod ?? "DAY"}
                    now={now}
                    note={
                      budgetMonth.autoFilled && !readOnly && (
                        <AutofillNote
                          monthId={budgetMonth.id}
                          monthName={monthName.format(new Date(year, month - 1))}
                          carryFrom={comp.carryFrom ? monthName.format(new Date(comp.carryFrom.year, comp.carryFrom.month - 1)) : null}
                        />
                      )
                    }
                  />
                }
              />
            </div>
          </ReadOnlyScope>
        </>
      )}

      {/* Deleting stays quiet and apart from the rest; a month without a
          plan only offers the plan. */}
      {budgetMonth && (
        <ReadOnlyScope readOnly={readOnly}>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs">
            <form action={deleteCurrentMonth}>
              <input type="hidden" name="year" value={year} />
              <input type="hidden" name="month" value={month} />
              <ConfirmSubmit
                message={`${monthYear.format(new Date(year, month - 1))} löschen? Alle Einträge dieses Monats sind dann weg. Den Plan kannst du danach neu anlegen.`}
                className={DELETE_CLASS}
              >
                Diesen Monat löschen
              </ConfirmSubmit>
            </form>
            <form action={deleteAllMonths}>
              <ConfirmSubmit
                message="Wirklich alle Monate löschen? Alles, was du darin eingetragen hast, ist dann weg. Nur deine Monatsgrundlage bleibt."
                className={DELETE_CLASS}
              >
                Alle Monate löschen
              </ConfirmSubmit>
            </form>
          </div>
        </ReadOnlyScope>
      )}
    </div>
  );
}

type View = NonNullable<Awaited<ReturnType<typeof loadMonthView>>>;
type Comp = NonNullable<
  ReturnType<Awaited<ReturnType<typeof loadMonthChain>>["get"]>
>;

/**
 * Names the carry row in the Einnahmen sheet: "Rest aus November", with the
 * year when a gap lies between, marked when it is only planned or was set by
 * hand.
 */
function carryLabel(comp: Comp, year: number, month: number): string {
  if (comp.carryIsOpening) return "Startguthaben";
  const prev = previousMonth(year, month);
  const from = comp.carryFrom ?? prev;
  const adjacent = from.year === prev.year && from.month === prev.month;
  const label = `Rest aus ${(adjacent ? monthName : monthYear).format(new Date(from.year, from.month - 1))}`;
  if (comp.carryComputed !== null) return `${label} (von dir angepasst)`;
  return comp.carryIsActual ? label : `${label} (laut Plan)`;
}

/**
 * The top of the Monat tab: what REALLY stays this month in the hero card
 * (`moneyLeft`, every category with the larger of plan and actual, a weekly
 * Richtwert with its coming weeks on top of what was spent; the running month with a bank balance counts from the
 * account), the note when next month's salary is already there, and the
 * transactions to review.
 */
function MonthHead({
  labels,
  selected,
  view,
  comp,
  actuals,
  active,
  running,
  basis,
  inbox,
  weekPlans,
  freeAmountPeriod,
  now,
  note,
}: {
  labels: SectionLabels;
  selected: { year: number; month: number };
  view: View;
  comp: Comp;
  actuals: Awaited<ReturnType<typeof loadMonthActuals>> | null;
  active: boolean;
  /** The month today is in: only there something "still" goes out. */
  running: boolean;
  /** Running month with a bank balance: the hero counts from the account. */
  basis: BalanceBasis | null;
  inbox: Awaited<ReturnType<typeof loadInbox>>;
  /** Weekly Richtwerte of the running month: their coming weeks stay set aside. */
  weekPlans: Record<string, WeekPlan>;
  freeAmountPeriod: Parameters<typeof freeAmountPer>[2];
  now: Date;
  /** Right under the hero: the app filled this month by itself. */
  note: ReactNode;
}) {
  const daysLeft = daysLeftInMonth(selected, now);
  const columns = view.columns.map((c) => ({
    ...c,
    plan: columnPlan(c),
    actual: actuals?.byColumn[c.id] ?? 0,
    reserved: weekPlans[c.id]?.reserved,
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
  const today = new Date(`${berlinToday(now)}T00:00:00Z`);
  const toGo =
    active && running
      ? stillToGo({
          columns: columns.map((c) => ({
            ...c,
            icon: categoryIcon(c),
            weeksLeft: weekPlans[c.id]?.weeks.filter((w) => w.reserved > 0).length,
          })),
          reserves: {
            name: labels.RUECKLAGE.name,
            icon: labels.RUECKLAGE.emoji,
            plan: comp.ruecklagen,
            actual: actuals?.ruecklagen ?? 0,
            entries: view.ruecklagen,
          },
          month: selected,
          today,
        })
      : null;
  const rows = startRows({
    columns,
    reserves: { plan: comp.ruecklagen, actual: actuals?.ruecklagen ?? 0 },
    active,
    fromBalance: account !== null,
    month: {
      ...selected,
      days: daysInMonth(selected.year, selected.month),
      daysLeft,
    },
    today,
  });
  const name = monthName.format(new Date(selected.year, selected.month - 1));
  const nextName = monthName.format(new Date(selected.year, selected.month));

  return (
    <>
      <MoneyLeftHero
        label={active ? `Wirklich übrig im ${name}` : `Laut Plan übrig im ${name}`}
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
      >
        {toGo && toGo.total > 0 && (
          <StillToGoButton
            toGo={toGo}
            until={`bis ${daysInMonth(selected.year, selected.month)}. ${name}`}
          />
        )}
      </MoneyLeftHero>
      {note}
      {account && account.held > 0 && (
        <HeldIncomeNote emoji={labels.INCOME.emoji} amount={account.held} monthName={nextName} />
      )}
      <InboxTeaser items={inbox.items} total={inbox.total} />
    </>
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
      <h1 className="mt-4 text-headline">Schön, dass du da bist</h1>
      <p className="mt-1.5 text-body text-muted">
        Noch {steps.length === 3 ? "drei" : "zwei"} Schritte, dann siehst du, was jeden Monat übrig bleibt.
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
