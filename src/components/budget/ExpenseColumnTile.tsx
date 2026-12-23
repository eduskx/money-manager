"use client";

import { useEffect, useState } from "react";

import type { ColumnSuggestion } from "@/lib/column-suggestions";
import type { EntryTracking } from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import { installmentSum } from "@/lib/installments";
import type { WeekPlan } from "@/lib/week-plan";
import { LockMark } from "@/components/icons";
import { ProgressRing } from "@/components/ui";

import { useUnseenSuggestions } from "./seen-suggestions";
import type { ColumnOption } from "./CategoryBookings";
import { ColumnSheet, type ColumnSheetColumn } from "./ColumnSheet";
import { categoryIcon, columnStatus } from "./column-status";
import { TileTrigger } from "./TileTrigger";

/**
 * One expense column as a tile: the emoji inside a ring that fills with what
 * was spent, the name, the amount spent and "von y · x %" underneath (S2,
 * Edu's pick 2026-12-21; no "x € frei"). Over an amount the user set, an
 * amber "+x € drüber" pill. A weekly Richtwert in the running month shows
 * "x € reserviert" for its coming weeks instead (`weekPlan`). A tap opens a
 * bottom sheet with the column's entries, where they are edited inline as
 * before (values directly, the name by tapping it). Held, the tile moves
 * (`SortableColumnGrid`).
 *
 * `actual` is set for real months. The template has no actuals, so there the
 * ring shows the column's share of the income instead.
 * The sheet itself is `ColumnSheet` (Start opens it too).
 */
export function ExpenseColumnTile({
  monthId,
  column,
  plan,
  actual,
  income,
  tracking = null,
  columns = [],
  suggestions = [],
  weekPlan,
}: {
  monthId: string;
  column: ColumnSheetColumn;
  /** The column's plan: its limit if set, else the sum of its entries. */
  plan: number;
  actual?: number;
  income: number;
  tracking?: EntryTracking;
  /** The month's categories: a booking can move to another one. */
  columns?: ColumnOption[];
  /** Steady charges found in the bookings that the plan does not know yet (T4). */
  suggestions?: ColumnSuggestion[];
  /** Weekly Richtwert in the running month: its weeks. */
  weekPlan?: WeekPlan;
}) {
  const [open, setOpen] = useState(false);
  const status = columnStatus({ plan, actual, income, fixed: column.fixed, reserved: weekPlan?.reserved });
  const ringValue = actual ?? plan;
  const ringMax = actual === undefined ? income : weekPlan ? actual + weekPlan.reserved : plan;
  const icon = categoryIcon(column);
  // The Monatsgrundlage says how much of it are Raten: that part ends.
  const rates = actual === undefined && column.budgetLimit === null ? installmentSum(column.entries) : 0;
  const detail = rates > 0 ? `davon ${formatEuro(rates)} Raten` : status.detail;
  // Once looked at, the hint has done its job: the list stays in the sheet.
  const { unseen, markSeen } = useUnseenSuggestions(suggestions);

  function openSheet() {
    setOpen(true);
    markSeen();
  }

  // Start links to a category with #spalte-<id>: open its sheet right away.
  useEffect(() => {
    if (window.location.hash === `#spalte-${column.id}`) {
      history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after mount
      setOpen(true);
    }
  }, [column.id]);

  return (
    <>
      <TileTrigger
        anchor={`spalte-${column.id}`}
        label={`${column.name}: ${status.spoken}.${
          unseen > 0 ? ` ${unseen} ${unseen === 1 ? "fester Betrag" : "feste Beträge"} gefunden.` : ""
        }${column.fixed ? " Lässt sich nicht löschen." : ""} Einträge anzeigen`}
        onOpen={openSheet}
        describedBy="sortier-hinweis"
        className="relative min-h-40"
      >
        {unseen > 0 && (
          <span className="absolute top-4 right-3 rounded-full bg-accent/12 px-2 py-0.5 text-[12px] font-bold text-accent tabular-nums">
            {unseen} gefunden
          </span>
        )}
        {/* The emoji sits in the ring (S2, Edu's pick). Without an amount
            there is nothing to fill, so just the emoji on a sunken disc. */}
        {status.percent === null ? (
          <span
            aria-hidden
            className="grid h-[60px] w-[60px] place-items-center rounded-full bg-sunken text-[26px]"
          >
            {icon}
          </span>
        ) : (
          // Fixed-width wrapper: keeps the ring left-aligned (it centers itself).
          <span className="w-[60px]">
            <ProgressRing
              value={ringValue}
              max={ringMax}
              label={status.ringLabel}
              size={60}
              thickness={7}
              track={weekPlan && weekPlan.reserved > 0 ? "reserved" : "sunken"}
            >
              <span aria-hidden className="text-[24px] leading-none">
                {icon}
              </span>
            </ProgressRing>
          </span>
        )}
        <span className="mt-3.5 line-clamp-2 text-[15px] font-bold leading-snug break-words">
          {column.fixed && <LockMark className="mr-1.5 h-3.5 w-3.5" />}
          {column.name}
        </span>
        <span className="mt-0.5 text-[19px] font-extrabold tabular-nums">
          {status.headline}
        </span>
        <span className={`text-[13px] tabular-nums ${status.detailTone}`}>
          {detail}
        </span>
        {status.over && (
          <span className="mt-1.5 self-start rounded-full bg-warning/15 px-2 py-0.5 text-[12px] font-bold text-warning tabular-nums">
            {status.over}
          </span>
        )}
        {status.reserved && (
          <span className="mt-1.5 -ml-0.5 self-start rounded-full bg-accent/12 px-2 py-0.5 text-[12px] font-bold whitespace-nowrap text-accent tabular-nums">
            {status.reserved}
          </span>
        )}
      </TileTrigger>

      <ColumnSheet
        open={open}
        onClose={() => setOpen(false)}
        monthId={monthId}
        column={column}
        plan={plan}
        actual={actual}
        income={income}
        tracking={tracking}
        columns={columns}
        suggestions={suggestions}
        weekPlan={weekPlan}
      />
    </>
  );
}
