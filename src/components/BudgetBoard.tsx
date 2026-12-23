import type { ReactNode } from "react";

import {
  columnPlan,
  MAX_EXPENSE_COLUMNS,
  type MonthView,
  type Totals,
} from "@/lib/month";
import type { MonthActuals } from "@/lib/transactions";
import type { ColumnSuggestion } from "@/lib/column-suggestions";
import type { EntryTracking } from "@/lib/entry-pill";
import type { SectionLabels } from "@/lib/section-labels";
import type { SavingsAccountOption } from "@/lib/tagesgeld";
import type { WeekPlan } from "@/lib/week-plan";
import { formatEuro } from "@/lib/format";
import { NewCategoryTile } from "@/components/budget/NewCategoryTile";
import { ExpenseColumnTile } from "@/components/budget/ExpenseColumnTile";
import { SortableColumnGrid } from "@/components/budget/SortableColumnGrid";
import { SaldoSummary } from "@/components/budget/SaldoSummary";
import { CarryOutRow, type CarryOut } from "@/components/budget/CarryOutRow";
import { MonthBasisButton } from "@/components/budget/MonthBasisButton";
import { SectionTile } from "@/components/budget/SectionTile";
import { InstallmentsRow } from "@/components/budget/InstallmentsRow";
import { installmentOverview } from "@/lib/installments";
import { LONG_MONTHS } from "@/lib/recurrence";
import { budgetSummary } from "@/components/budget/budget-summary";
import { tileHeading } from "@/components/styles";

/**
 * A month or the template, one board for both.
 *
 * Real months live in the Monat tab (Start and Budget merged, Edu's pick C,
 * 2026-12-21): the page passes its hero as `head`, then the section
 * "Monat" (Monatsgrundlage button beside the heading, Einnahmen and
 * Rücklagen as two tiles, the running installments (P7), the "Geht in den
 * ‹Monat›" card; P3, Edu's pick A),
 * then the categories as ring tiles. The template keeps Budget variant B: a slim
 * Saldo with a split bar and Einnahmen/Rücklagen as two tiles. Every row and
 * tile opens a sheet with its entries.
 *
 * Real months pass `actuals` (from the transactions): then every figure shows
 * plan and actual. The template has none, so it shows the plan only.
 *
 * Layout: phone = one column. From lg the Saldo sits left of the two tiles,
 * the expense columns span the full width below.
 *
 * `carry`: the computed carry-over, `null` in the template. `totals.income`
 * and `totals.restbetrag` already include it. `carryLabel` names its row,
 * "Rest" by default, "Rest aus ‹Monat›" in real months.
 */
export function BudgetBoard({
  monthId,
  labels,
  installmentEmoji,
  view,
  totals,
  carry = null,
  carryLabel = "Rest",
  actuals,
  tracking = null,
  savingsAccounts = null,
  carryOut = null,
  head = null,
  suggestions = {},
  weekPlans = {},
}: {
  monthId: string;
  /** The household's names and emojis of Einnahmen and Rücklagen. */
  labels: SectionLabels;
  /** Own emoji of the Raten row, null = the standard one. */
  installmentEmoji: string | null;
  view: MonthView;
  totals: Totals;
  carry?: number | null;
  carryLabel?: string;
  actuals?: MonthActuals;
  /** Real months: which month and whether paid / open can be judged. */
  tracking?: EntryTracking;
  /** The household's savings accounts: a reserve can point to one (S4). */
  savingsAccounts?: SavingsAccountOption[] | null;
  /** What carries into the next existing month (tap to correct by hand). */
  carryOut?: CarryOut | null;
  /** Real months: the hero and what goes with it, in place of the slim Saldo. */
  head?: ReactNode;
  /** The running month: steady charges the plan lacks, by category id (T4). */
  suggestions?: Record<string, ColumnSuggestion[]>;
  /** The running month: the weeks of every weekly Richtwert, by category id. */
  weekPlans?: Record<string, WeekPlan>;
}) {
  const columnOptions = view.columns.map((c) => ({
    id: c.id,
    name: c.name,
    emoji: c.emoji,
  }));
  const columns = actuals
    ? view.columns.map((c) => ({
        plan: columnPlan(c),
        actual: actuals.byColumn[c.id] ?? 0,
        reserved: weekPlans[c.id]?.reserved,
      }))
    : undefined;
  const summary = budgetSummary(
    totals,
    carry,
    actuals ?? null,
    view.income,
    columns,
  );
  // Running installments of this month (P7): one row under the two tiles.
  const installments = tracking ? installmentOverview(view.columns, tracking.month) : null;
  const share =
    totals.income > 0 ? (totals.ruecklagen / totals.income) * 100 : 0;

  const income = (variant: "tile" | "card") => (
    <SectionTile
      variant={variant}
      section="INCOME"
      label={labels.INCOME}
      monthId={monthId}
      entries={view.income}
      plan={totals.income}
      actual={summary.ist?.income}
      received={summary.ist?.incomeReceived}
      missing={summary.ist?.incomeMissing}
      carry={carry}
      carryLabel={carryLabel}
      tracking={tracking}
      columns={columnOptions}
    />
  );
  const reserves = (variant: "tile" | "card") => (
    <SectionTile
      variant={variant}
      section="RUECKLAGE"
      label={labels.RUECKLAGE}
      monthId={monthId}
      entries={view.ruecklagen}
      plan={totals.ruecklagen}
      actual={summary.ist?.ruecklagen}
      share={share}
      tracking={tracking}
      savingsAccounts={savingsAccounts}
      columns={columnOptions}
    />
  );

  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2 lg:items-start">
      {head ? (
        <>
          <div className="min-w-0">{head}</div>
          <section aria-labelledby="monat-heading" className="min-w-0">
            {/* The Monatsgrundlage sits right beside the heading (P3, Edu
                2026-12-21): high enough to be found on a new account. */}
            <div className="mx-1 mb-3 flex items-center justify-between gap-3">
              <h2 id="monat-heading" className={tileHeading}>
                Monat
              </h2>
              <MonthBasisButton />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {income("card")}
              {reserves("card")}
            </div>
            {installments && tracking && (
              <InstallmentsRow
                overview={installments}
                emoji={installmentEmoji}
                monthId={monthId}
                monthName={LONG_MONTHS[tracking.month.month - 1]}
                hasBookings={tracking.active}
                columns={view.columns.map(({ id, name, emoji, fixed, budgetLimit }) => ({
                  id,
                  name,
                  emoji,
                  fixed,
                  budgetLimit,
                }))}
              />
            )}
            {carryOut && <CarryOutRow carryOut={carryOut} />}
          </section>
        </>
      ) : (
        <>
          <SaldoSummary summary={summary} reserveName={labels.RUECKLAGE.name} />
          <div className="grid grid-cols-2 gap-3">
            {income("tile")}
            {reserves("tile")}
          </div>
        </>
      )}

      {/* Expense columns: a grid of ring tiles directly on the canvas (no
          cards in cards). `@container`: the number of columns follows the
          width of this area, not the screen (phone 2, wider 3, desktop 4). */}
      <section
        aria-labelledby="ausgaben-heading"
        className="@container mt-2 min-w-0 lg:col-span-2"
      >
        <div className="mx-1 mb-3 flex items-baseline justify-between gap-3">
          <h2 id="ausgaben-heading" className={tileHeading}>
            Ausgaben
          </h2>
          <span className="text-[13px] text-muted tabular-nums">
            {summary.ist ? (
              <>
                <span className="font-semibold text-ink">
                  {formatEuro(summary.ist.expenses)}
                </span>{" "}
                von {formatEuro(totals.ausgaben)}
              </>
            ) : (
              <>
                Plan{" "}
                <span className="font-semibold text-ink">
                  {formatEuro(totals.ausgaben)}
                </span>
              </>
            )}
          </span>
        </div>
        <SortableColumnGrid
          monthId={monthId}
          isTemplate={carry === null}
          className="grid grid-cols-2 gap-3 @min-[560px]:grid-cols-3 @min-[880px]:grid-cols-4"
          tiles={view.columns.map((c) => ({
            id: c.id,
            name: c.name,
            tile: (
              <ExpenseColumnTile
                monthId={monthId}
                column={c}
                plan={columnPlan(c)}
                actual={actuals ? (actuals.byColumn[c.id] ?? 0) : undefined}
                income={totals.income}
                tracking={tracking}
                columns={columnOptions}
                suggestions={suggestions[c.id]}
                weekPlan={weekPlans[c.id]}
              />
            ),
          }))}
        >
          {view.columns.length < MAX_EXPENSE_COLUMNS && (
            <NewCategoryTile monthId={monthId} isTemplate={tracking === null} />
          )}
        </SortableColumnGrid>
      </section>
    </div>
  );
}
