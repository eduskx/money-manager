"use client";

import { useEffect, useState } from "react";

import type { EntryTracking } from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import { progress } from "@/lib/progress";
import { ProgressRing } from "@/components/ui";

import type { ColumnOption } from "./CategoryBookings";
import { ColumnSheet, type ColumnSheetColumn } from "./ColumnSheet";
import { columnStatus } from "./column-status";
import { TileTrigger } from "./TileTrigger";

/**
 * One expense column as a tile (ring + name + plan vs actual). Real months
 * lead with what is still free ("140,88 € frei", Edu's pick A in simplify S1),
 * spent vs plan small underneath. A tap opens a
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
}) {
  const [open, setOpen] = useState(false);
  const status = columnStatus({ plan, actual, income });
  const ringValue = actual ?? plan;
  const ringMax = actual === undefined ? income : plan;
  const ring = progress(ringValue, ringMax);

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
        label={`${column.name}: ${status.spoken}. Einträge anzeigen`}
        onOpen={() => setOpen(true)}
        describedBy="sortier-hinweis"
        className="min-h-40"
      >
        {/* Fixed-width wrapper: keeps the ring left-aligned (it centers itself). */}
        <span className="w-[60px]">
          <ProgressRing
            value={ringValue}
            max={ringMax}
            label={status.ringLabel}
            size={60}
            thickness={7}
            track="sunken"
          >
            <span aria-hidden className="text-[11px] font-bold tabular-nums">
              {ring.percent} %
            </span>
          </ProgressRing>
        </span>
        <span className="mt-3.5 line-clamp-2 text-[15px] font-bold leading-snug break-words">
          {column.emoji && <span aria-hidden>{column.emoji} </span>}
          {column.name}
        </span>
        {actual === undefined ? (
          <>
            <span className="mt-1 text-[15px] font-bold tabular-nums">
              {formatEuro(plan)}
            </span>
            <span className="text-[13px] text-muted tabular-nums">
              {status.text}
            </span>
          </>
        ) : (
          <>
            <span
              className={`mt-1 text-[15px] font-bold tabular-nums ${status.headlineTone}`}
            >
              {status.text}
            </span>
            {(plan > 0 || actual > 0) && (
              <span className="text-[13px] text-muted tabular-nums">
                {formatEuro(actual)} von {formatEuro(plan)}
              </span>
            )}
          </>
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
      />
    </>
  );
}
