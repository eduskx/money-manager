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
import { loadBankStatus } from "@/lib/bank/actions";
import { daysInMonth } from "@/lib/estimate";
import { balanceBar, freePercent, moneyLeftBar, startRows } from "@/lib/start-rows";
import { berlinToday } from "@/lib/entry-pill";
import { loadAccountOptions } from "@/lib/tagesgeld";
import { BudgetBoard } from "@/components/BudgetBoard";
import type { CarryOut } from "@/components/budget/CarryOutRow";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EmptyMonthTile } from "@/components/EmptyMonthTile";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { IconHome } from "@/components/icons";
import { HeldIncomeNote, MoneyLeftHero } from "@/components/start/MoneyLeft";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { Card, cx, focusRing, LinkRow, LinkRows } from "@/components/ui";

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
 * review, one list card "Monat" (Einnahmen, Rücklagen, what carries into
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
  const [budgetMonth, chain, hasTemplate] = await Promise.all([
    getMonth(household.id, year, month),
    loadMonthChain(household.id, household.carryOver),
    templateHasEntries(household.id),
  ]);
  // The running month with bank data counts from the account balance.
  const running =
    berlinToday(now).slice(0, 7) ===
    `${year}-${String(month).padStart(2, "0")}`;
  const [view, actuals, inbox, active, basis, savingsAccounts] =
    await Promise.all([
      budgetMonth ? loadMonthView(budgetMonth.id) : null,
      budgetMonth ? loadMonthActuals(budgetMonth.id) : null,
      loadInbox(household.id, 1),
      hasTransactions(household.id),
      budgetMonth && running
        ? loadBalanceBasis(prisma, household.id, budgetMonth.id, selected)
        : null,
      loadAccountOptions(household.id),
    ]);
  const comp = chain.get(monthKey(year, month));
  const generatedKeys = Array.from(chain.keys());
  const readOnly = household.role === "VIEWER";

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
            <EmptyMonthTile householdId={household.id} year={year} month={month} />
          </div>
        </ReadOnlyScope>
      ) : (
        <>
          {comp.beforeStart && (
            <p className="mt-5 rounded-card bg-sunken px-4 py-3 text-callout">
              <b>Vor deinem Start.</b> {monthName.format(new Date(year, month - 1))}{" "}
              zählt nicht mehr mit, nichts davon geht in die Monate danach. Du
              kannst ihn ansehen oder löschen.
            </p>
          )}
          <ReadOnlyScope readOnly={readOnly}>
            <div className={cx("mt-7 lg:mt-6", comp.beforeStart && "opacity-75")}>
              <BudgetBoard
                monthId={budgetMonth.id}
                view={view}
                totals={comp}
                carry={comp.hasPrev ? comp.carry : null}
                carryLabel={carryLabel(comp, year, month)}
                actuals={actuals ?? undefined}
                tracking={{ month: selected, today: berlinToday(now), active }}
                savingsAccounts={savingsAccounts}
                carryOut={carryOut}
                head={
                  <MonthHead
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
                }
              />
            </div>
          </ReadOnlyScope>
        </>
      )}

      <LinkRows className="mt-6">
        <LinkRow href="/dashboard/vorlage" icon={<span aria-hidden className="text-[20px]">📋</span>}>
          <span className="block font-semibold">Standardplan</span>
          <span className="block text-caption text-muted">
            Grundlage für jeden neuen Monat
          </span>
        </LinkRow>
      </LinkRows>

      <ReadOnlyScope readOnly={readOnly}>
        {/* Deleting stays quiet and apart from the rest, and only where
            there is something to delete. */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs">
          {budgetMonth && (
            <form action={deleteCurrentMonth}>
              <input type="hidden" name="year" value={year} />
              <input type="hidden" name="month" value={month} />
              <ConfirmSubmit
                message={`„${monthYear.format(new Date(year, month - 1))}“ wirklich löschen? Alle Einträge dieses Monats gehen verloren. Du bleibst auf dem Monat und kannst den Plan neu übernehmen.`}
                className={DELETE_CLASS}
              >
                Diesen Monat löschen
              </ConfirmSubmit>
            </form>
          )}
          {generatedKeys.length > 0 && (
            <form action={deleteAllMonths}>
              <ConfirmSubmit
                message={`Wirklich ALLE Monate löschen? Alle eingetragenen Monatsdaten gehen verloren, der Standardplan bleibt. Jeder Monat ist danach wieder leer; du landest beim aktuellen Monat (${monthYear.format(now)}).`}
                className={DELETE_CLASS}
              >
                Alle Monate löschen
              </ConfirmSubmit>
            </form>
          )}
        </div>
      </ReadOnlyScope>
    </div>
  );
}

type View = NonNullable<Awaited<ReturnType<typeof loadMonthView>>>;
type Comp = NonNullable<
  ReturnType<Awaited<ReturnType<typeof loadMonthChain>>["get"]>
>;

/**
 * Names the carry row in the Einnahmen sheet: "Vormonat" from the calendar
 * month before, "Übertrag aus ‹Monat Jahr›" across a gap, marked when it
 * came from actuals or was set by hand.
 */
function carryLabel(comp: Comp, year: number, month: number): string | undefined {
  if (comp.carryIsOpening) return "Startguthaben";
  const prev = previousMonth(year, month);
  const acrossGap =
    comp.carryFrom &&
    !(comp.carryFrom.year === prev.year && comp.carryFrom.month === prev.month)
      ? `Übertrag aus ${monthYear.format(new Date(comp.carryFrom.year, comp.carryFrom.month - 1))}`
      : undefined;
  if (comp.carryComputed !== null) return `${acrossGap ?? "Vormonat"} (von Hand)`;
  if (comp.carryIsActual) return `${acrossGap ?? "Vormonat"} (Ist)`;
  return acrossGap;
}

/**
 * The top of the Monat tab: what REALLY stays this month in the hero card
 * (`moneyLeft`, every category with the larger of plan and actual, no
 * projection; the running month with a bank balance counts from the
 * account), the note when next month's salary is already there, and the
 * transactions to review.
 */
function MonthHead({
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
    month: {
      ...selected,
      days: daysInMonth(selected.year, selected.month),
      daysLeft,
    },
    today: new Date(`${berlinToday(now)}T00:00:00Z`),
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
      />
      {account && account.held > 0 && (
        <HeldIncomeNote amount={account.held} monthName={nextName} />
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
