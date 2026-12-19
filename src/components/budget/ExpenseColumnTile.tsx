"use client";

import { useEffect, useState, useTransition } from "react";

import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import {
  deleteExpenseColumn,
  renameExpenseColumn,
  setColumnLimit,
} from "@/lib/actions";
import { formatAmountInput, formatEuro } from "@/lib/format";
import { progress } from "@/lib/progress";
import { AddEntry } from "@/components/AddEntry";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { IconTrash } from "@/components/icons";
import {
  ProgressBar,
  ProgressRing,
  SegmentedControl,
  Sheet,
} from "@/components/ui";

import { CategoryBookings, type ColumnOption } from "./CategoryBookings";
import { EmojiPicker } from "./EmojiPicker";
import { EstimatePanel } from "./EstimatePanel";
import { EntryList } from "./EntryList";
import { columnStatus } from "./column-status";
import { TileTrigger } from "./TileTrigger";

/**
 * One expense column as a tile (ring + name + plan vs actual). Real months
 * lead with what is still free ("140,88 € frei", Edu's pick A in simplify S1),
 * spent vs plan small underneath. A tap opens a
 * bottom sheet with the column's entries, where they are edited inline as
 * before (values directly, the name via the pencil).
 *
 * `actual` is set for real months. The template has no actuals, so there the
 * ring shows the column's share of the income instead.
 */
const MONTH_NAME = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  timeZone: "UTC",
});

const MODE_OPTIONS = [
  { value: "sum", label: "Feste Beträge" },
  { value: "limit", label: "Richtwert" },
] as const;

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
  column: {
    id: string;
    name: string;
    budgetLimit: number | null;
    estimateWeekly: number | null;
    estimateAuto: boolean;
    emoji: string | null;
    entries: EntryView[];
  };
  /** The column's plan: its limit if set, else the sum of its entries. */
  plan: number;
  actual?: number;
  income: number;
  tracking?: EntryTracking;
  /** The month's categories: a booking can move to another one. */
  columns?: ColumnOption[];
}) {
  const [open, setOpen] = useState(false);
  // Where the plan comes from (variant B, Edu's pick): the entries or an own
  // limit. Local state, so the switch reacts at once; switching back to the
  // entries clears the stored limit.
  const [mode, setMode] = useState<"sum" | "limit">(
    column.budgetLimit === null ? "sum" : "limit",
  );
  const [, startTransition] = useTransition();
  const entrySum = column.entries.reduce((sum, e) => sum + e.amount, 0);
  const status = columnStatus({ plan, actual, income });
  const ringValue = actual ?? plan;
  const ringMax = actual === undefined ? income : plan;
  const ring = progress(ringValue, ringMax);
  const fallbackIcon = mode === "limit" ? "≈" : "🔒";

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

  function chooseMode(next: "sum" | "limit") {
    setMode(next);
    if (next === "sum" && column.budgetLimit !== null) {
      const fd = new FormData();
      fd.set("id", column.id);
      fd.set("limit", "");
      startTransition(() => setColumnLimit(fd));
    }
  }

  return (
    <>
      <TileTrigger
        anchor={`spalte-${column.id}`}
        label={`${column.name}: ${status.spoken}. Einträge anzeigen`}
        onOpen={() => setOpen(true)}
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

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={column.name}
        hideTitle
      >
        <div className="mx-1 flex min-w-0 flex-wrap items-center gap-2">
          <EmojiPicker
            columnId={column.id}
            emoji={column.emoji}
            fallback={fallbackIcon}
          />
          <EditableName
            id={column.id}
            name={column.name}
            action={renameExpenseColumn}
            ariaLabel="Name der Kategorie"
            className="text-xl font-extrabold text-ink"
            iconClassName="text-faint"
          />
        </div>

        <SegmentedControl
          label="Wie die Kategorie geplant wird"
          options={MODE_OPTIONS}
          value={mode}
          onChange={chooseMode}
          className="mt-3"
        />

        {mode === "limit" && (
          <EstimatePanel
            column={column}
            actual={actual}
            tracking={tracking}
            placeholder={formatAmountInput(entrySum)}
          />
        )}

        <div className="mx-1 mt-4">
          {mode === "limit" && actual !== undefined && (
            <p className="mb-2 flex items-baseline justify-between gap-3">
              <span className="text-callout text-muted">
                Diesen Monat ausgegeben
              </span>
              <span className="text-headline font-bold tabular-nums">
                {formatEuro(actual)}
              </span>
            </p>
          )}
          <ProgressBar
            value={ringValue}
            max={ringMax}
            label={status.ringLabel}
            valueText={status.spoken}
          />
          <div className="mt-2 flex justify-between gap-3 text-[13px] tabular-nums">
            <span className="text-muted">
              {actual === undefined
                ? `Plan ${formatEuro(plan)}`
                : `Ist ${formatEuro(actual)} von ${formatEuro(plan)}`}
            </span>
            <span className={status.toneClass}>{status.text}</span>
          </div>
        </div>

        {/* A Richtwert category of a real month lists its bookings (L3). */}
        {mode === "limit" && actual !== undefined && tracking && (
          <CategoryBookings
            columnId={column.id}
            active={open}
            icon={column.emoji ?? fallbackIcon}
            columns={columns}
            entryCount={column.entries.length}
            monthName={MONTH_NAME.format(
              new Date(Date.UTC(tracking.month.year, tracking.month.month - 1, 1)),
            )}
          />
        )}

        {/* The entries only under "Summe der Einträge": with an own limit they
            don't set the plan, and the sheet stays short (Edu's wish). */}
        {mode === "sum" && (
          <>
            <div className="mt-3">
              <EntryList entries={column.entries} tracking={tracking} />
            </div>
            <AddEntry
              monthId={monthId}
              section="EXPENSE"
              columnId={column.id}
            />
          </>
        )}

        <form
          action={deleteExpenseColumn}
          className="mt-6 border-t border-line pt-3"
        >
          <input type="hidden" name="id" value={column.id} />
          <ConfirmSubmit
            message={`Kategorie „${column.name}“ mit allen Einträgen wirklich löschen?`}
            className="inline-flex min-h-11 items-center gap-2 rounded-field px-2 text-sm font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <IconTrash className="h-4 w-4" />
            Kategorie löschen
          </ConfirmSubmit>
        </form>
      </Sheet>
    </>
  );
}
