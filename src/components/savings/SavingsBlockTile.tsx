"use client";

import { useState } from "react";

import { deleteCustomBlock, renameTagesgeldBlock } from "@/lib/actions";
import { formatEuro } from "@/lib/format";
import type { TagesgeldEntryView } from "@/lib/tagesgeld";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { TagesgeldAddEntry } from "@/components/TagesgeldAddEntry";
import { TagesgeldEntryRow } from "@/components/TagesgeldEntryRow";
import { TileTrigger } from "@/components/budget/TileTrigger";
import { IconTrash } from "@/components/icons";
import { Sheet } from "@/components/ui";

function postenText(count: number) {
  return count === 1 ? "1 Eintrag" : `${count} Einträge`;
}

/**
 * One block of a savings account as a tile (sum + count), like the expense
 * columns in Budget. A tap opens a sheet with the entries, edited inline:
 * values directly, the name of an own block via the pencil.
 *
 * `year` is set for Einnahmen/Ausgaben: they are kept per year, new entries
 * go into the shown year. `custom` blocks can be renamed and deleted and do
 * not count towards the balance, which the tile says.
 */
export function SavingsBlockTile({
  blockId,
  title,
  entries,
  year = null,
  custom = false,
}: {
  blockId: string;
  title: string;
  entries: TagesgeldEntryView[];
  year?: number | null;
  custom?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sum = entries.reduce((total, e) => total + e.amount, 0);
  const heading = year !== null ? `${title} ${year}` : title;
  const meta = custom ? `${postenText(entries.length)} · nicht im Saldo` : postenText(entries.length);

  return (
    <>
      <TileTrigger
        anchor={`block-${blockId}`}
        label={`${heading}: ${formatEuro(sum)}, ${meta}. Einträge anzeigen`}
        onOpen={() => setOpen(true)}
        className="min-h-28"
      >
        <span className="line-clamp-2 text-[13px] text-muted break-words">{heading}</span>
        <span className="mt-0.5 text-[17px] font-bold tabular-nums">{formatEuro(sum)}</span>
        <span className="mt-auto pt-1 text-[13px] text-faint tabular-nums">{meta}</span>
      </TileTrigger>

      <Sheet open={open} onClose={() => setOpen(false)} title={heading} hideTitle={custom}>
        {custom && (
          <div className="mx-1 mb-2 flex min-w-0 items-center gap-1">
            <EditableName
              id={blockId}
              name={title}
              action={renameTagesgeldBlock}
              ariaLabel="Name des Blocks"
              className="text-xl font-extrabold text-ink"
              iconClassName="text-faint"
            />
          </div>
        )}
        <p className="mx-1 text-[13px] text-muted tabular-nums">
          Summe {formatEuro(sum)}
          {custom && " · zählt nicht in den Kontostand"}
        </p>

        <div className="mt-3 space-y-0.5">
          {entries.map((e) => (
            <TagesgeldEntryRow
              key={e.id}
              id={e.id}
              label={e.label}
              amount={e.amount}
              formula={e.formula}
            />
          ))}
        </div>
        <TagesgeldAddEntry blockId={blockId} year={year} />

        {custom && (
          <form action={deleteCustomBlock} className="mt-6 border-t border-line pt-3">
            <input type="hidden" name="id" value={blockId} />
            <ConfirmSubmit
              message={`Block „${title}“ mit allen Einträgen wirklich löschen?`}
              className="inline-flex min-h-11 items-center gap-2 rounded-field px-2 text-sm font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <IconTrash className="h-4 w-4" />
              Block löschen
            </ConfirmSubmit>
          </form>
        )}
      </Sheet>
    </>
  );
}
