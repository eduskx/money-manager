"use client";

import { useState, useTransition } from "react";

import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import {
  deleteExpenseColumn,
  renameExpenseColumn,
  setColumnLimit,
} from "@/lib/actions";
import { formatAmountInput, formatEuro } from "@/lib/format";
import { AddEntry } from "@/components/AddEntry";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { IconTrash } from "@/components/icons";
import { ProgressBar, SegmentedControl, Sheet } from "@/components/ui";

import { CategoryBookings, type ColumnOption } from "./CategoryBookings";
import { EmojiPicker } from "./EmojiPicker";
import { EstimatePanel } from "./EstimatePanel";
import { EntryList, NotDueList } from "./EntryList";
import { columnStatus } from "./column-status";

const MONTH_NAME = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  timeZone: "UTC",
});

const MODE_OPTIONS = [
  { value: "sum", label: "Feste Beträge" },
  { value: "limit", label: "Richtwert" },
] as const;

export type ColumnSheetColumn = {
  id: string;
  name: string;
  budgetLimit: number | null;
  estimateWeekly: number | null;
  estimateAuto: boolean;
  emoji: string | null;
  /** The locked Fixkosten category: always fixed amounts, can't be deleted. */
  fixed: boolean;
  entries: EntryView[];
  /** Fixkosten items not due this month (count 0 here). */
  notDue: EntryView[];
};

/**
 * The sheet of one category: name and emoji, "Feste Beträge | Richtwert",
 * the Richtwert panel with the month's bookings, or the entries. Opened from
 * its tile in Budget and, since L4, from its row on Start (same sheet, no
 * tab switch).
 */
export function ColumnSheet({
  open,
  onClose,
  monthId,
  column,
  plan,
  actual,
  income,
  tracking = null,
  columns = [],
}: {
  open: boolean;
  onClose: () => void;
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
  // Where the plan comes from (variant B, Edu's pick): the entries or an own
  // limit. Local state, so the switch reacts at once; the server parks the
  // Richtwert under "Feste Beträge" and brings it back (switchEstimateMode).
  const [mode, setMode] = useState<"sum" | "limit">(
    column.budgetLimit === null ? "sum" : "limit",
  );
  const [, startTransition] = useTransition();
  const entrySum = column.entries.reduce((sum, e) => sum + e.amount, 0);
  const status = columnStatus({ plan, actual, income });
  const ringValue = actual ?? plan;
  const ringMax = actual === undefined ? income : plan;
  const fallbackIcon = mode === "limit" ? "≈" : "🔒";
  const monthName = tracking
    ? MONTH_NAME.format(new Date(Date.UTC(tracking.month.year, tracking.month.month - 1, 1)))
    : null;

  function chooseMode(next: "sum" | "limit") {
    if (next === mode) return;
    setMode(next);
    const fd = new FormData();
    fd.set("id", column.id);
    fd.set("mode", next);
    startTransition(() => setColumnLimit(fd));
  }

  return (
      <Sheet
        open={open}
        onClose={onClose}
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
          />
        </div>

        {column.fixed ? (
          // Fixkosten are always fixed amounts (R3): no Richtwert switch.
          <>
            <p className="mx-1 mt-1 text-callout text-muted">
              Feste Beträge · bleibt jeden Monat
            </p>
            <p className="mx-1 mt-3 text-headline font-extrabold tabular-nums">
              {formatEuro(plan)} {monthName ? `im ${monthName}` : "pro Monat"}
            </p>
            {column.notDue.length > 0 && (
              <p className="mx-1 text-callout text-muted">
                {monthName
                  ? "Nur was diesen Monat fällig ist"
                  : "Nur was jeden Monat fällig ist"}
              </p>
            )}
          </>
        ) : (
          <SegmentedControl
            label="Wie die Kategorie geplant wird"
            options={MODE_OPTIONS}
            value={mode}
            onChange={chooseMode}
            className="mt-3"
          />
        )}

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

        {/* The entries only under "Summe der Einträge": with an own limit they
            don't set the plan, and the sheet stays short (Edu's wish). */}
        {mode === "sum" && (
          <>
            <div className="mt-3">
              {column.notDue.length > 0 && (
                <GroupHeading
                  label={tracking ? "Diesen Monat fällig" : "Jeden Monat"}
                  count={column.entries.length}
                />
              )}
              <EntryList
                entries={column.entries}
                tracking={tracking}
                recurring={column.fixed}
              />
            </div>
            <AddEntry
              monthId={monthId}
              section="EXPENSE"
              columnId={column.id}
            />
            {column.notDue.length > 0 && (
              <div className="mt-5">
                <GroupHeading
                  label={tracking ? "Diesen Monat nicht fällig" : "Nicht jeden Monat"}
                  count={column.notDue.length}
                />
                <NotDueList entries={column.notDue} tracking={tracking} />
              </div>
            )}
          </>
        )}

        {/* Every category of a real month lists its bookings (L3, since
            Granola 2026-12-20 also fixed ones), with "Umsatz zuweisen". */}
        {actual !== undefined && tracking?.active && (
          <CategoryBookings
            monthId={monthId}
            target={{ kind: "column", columnId: column.id }}
            active={open}
            icon={column.emoji ?? fallbackIcon}
            columns={columns}
            entryCount={mode === "limit" ? column.entries.length : 0}
            monthName={monthName ?? ""}
          />
        )}

        {!column.fixed && (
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
        )}
      </Sheet>
  );
}

/** "DIESEN MONAT FÄLLIG · 5" above a group of Fixkosten items. */
function GroupHeading({ label, count }: { label: string; count: number }) {
  return (
    <h3 className="mx-1 mb-1 flex justify-between text-micro font-bold tracking-[0.12em] text-muted uppercase">
      <span>{label}</span>
      <span className="tabular-nums">{count}</span>
    </h3>
  );
}
