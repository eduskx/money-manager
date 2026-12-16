"use client";

import { type KeyboardEvent, type MouseEvent, useState } from "react";

import type { EntryView } from "@/lib/month";
import { deleteExpenseColumn, renameExpenseColumn } from "@/lib/actions";
import { formatEuro } from "@/lib/format";
import { progress } from "@/lib/progress";
import { AddEntry } from "@/components/AddEntry";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { EntryRow } from "@/components/EntryRow";
import { IconTrash } from "@/components/icons";
import { ProgressBar, ProgressRing, Sheet } from "@/components/ui";

import { columnStatus } from "./column-status";

/**
 * One expense column as a tile (ring + name + plan vs actual). A tap opens a
 * bottom sheet with the column's entries, where they are edited inline as
 * before (values directly, the name via the pencil).
 *
 * `actual` is set for real months. The template has no actuals, so there the
 * ring shows the column's share of the income instead.
 */
export function ExpenseColumnTile({
  monthId,
  column,
  plan,
  actual,
  income,
}: {
  monthId: string;
  column: { id: string; name: string; entries: EntryView[] };
  plan: number;
  actual?: number;
  income: number;
}) {
  const [open, setOpen] = useState(false);
  const status = columnStatus({ plan, actual, income });
  const ringValue = actual ?? plan;
  const ringMax = actual === undefined ? income : plan;
  const ring = progress(ringValue, ringMax);

  // The trigger is an <a>, not a <button>: viewers see the budget inside a
  // disabled <fieldset> (ReadOnlyScope), which disables every button in it.
  // A link is not a form control, so viewers can still open the sheet and read
  // the entries, while the fields in the sheet stay disabled for them.
  function openSheet(e: MouseEvent | KeyboardEvent) {
    e.preventDefault();
    setOpen(true);
  }

  return (
    <>
      <a
        href={`#spalte-${column.id}`}
        role="button"
        aria-haspopup="dialog"
        aria-label={`${column.name}: ${status.spoken}. Posten anzeigen`}
        onClick={openSheet}
        onKeyDown={(e) => {
          if (e.key === " ") openSheet(e);
        }}
        className="flex min-h-40 min-w-0 flex-col rounded-tile border border-line bg-surface p-4 text-ink shadow-sm transition duration-(--motion-fast) ease-standard hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 active:scale-[0.98] motion-reduce:active:scale-100"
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
          {column.name}
        </span>
        <span className="mt-1 text-[15px] font-bold tabular-nums">
          {formatEuro(actual ?? plan)}
        </span>
        {actual !== undefined && (
          <span className="text-[13px] text-muted tabular-nums">von {formatEuro(plan)}</span>
        )}
        <span className={`mt-0.5 text-[13px] tabular-nums ${status.toneClass}`}>
          {status.text}
        </span>
      </a>

      <Sheet open={open} onClose={() => setOpen(false)} title={column.name} hideTitle>
        <div className="mx-1 flex min-w-0 items-center gap-1">
          <EditableName
            id={column.id}
            name={column.name}
            action={renameExpenseColumn}
            ariaLabel="Name der Spalte"
            className="text-xl font-extrabold text-ink"
            iconClassName="text-faint"
          />
        </div>

        <div className="mx-1 mt-3">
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

        <div className="mt-3 space-y-0.5">
          {column.entries.map((e) => (
            <EntryRow
              key={e.id}
              id={e.id}
              label={e.label}
              amount={e.amount}
              formula={e.formula}
            />
          ))}
        </div>
        <AddEntry monthId={monthId} section="EXPENSE" columnId={column.id} />

        <form action={deleteExpenseColumn} className="mt-6 border-t border-line pt-3">
          <input type="hidden" name="id" value={column.id} />
          <ConfirmSubmit
            message={`Spalte „${column.name}“ mit allen Einträgen wirklich löschen?`}
            className="inline-flex min-h-11 items-center gap-2 rounded-field px-2 text-sm font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <IconTrash className="h-4 w-4" />
            Spalte löschen
          </ConfirmSubmit>
        </form>
      </Sheet>
    </>
  );
}
