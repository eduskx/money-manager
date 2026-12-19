import type { ReactNode } from "react";

import { openTotal, type EntryTracking } from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import type { EntryView } from "@/lib/month";
import { EntryRow } from "@/components/EntryRow";

import { EntryStatusIcon, EntryStatusText, OpenTotalLine } from "./EntryStatus";

/**
 * The editable entries of a sheet in their own order, each with its status
 * icon left of the name and a status line under it. With bank data one line
 * on top sums what is still open; the list is never regrouped by status
 * (Edu, 2026-12-19). `extra` adds something to an entry's status line
 * (Rücklagen: the account).
 */
export function EntryList({
  entries,
  tracking,
  extra,
}: {
  entries: EntryView[];
  tracking: EntryTracking;
  extra?: (entry: EntryView) => ReactNode;
}) {
  const open = openTotal(entries, tracking);
  return (
    <div className="mt-1">
      {open !== null && open > 0 && <OpenTotalLine total={formatEuro(open)} />}
      <div className="space-y-0.5">
        {entries.map((e) => (
          <EntryRow
            key={e.id}
            id={e.id}
            label={e.label}
            amount={e.amount}
            formula={e.formula}
            leading={<EntryStatusIcon entry={e} tracking={tracking} />}
            status={
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <EntryStatusText entry={e} tracking={tracking} />
                {extra?.(e)}
              </span>
            }
          />
        ))}
      </div>
    </div>
  );
}
