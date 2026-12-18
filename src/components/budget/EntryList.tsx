import type { ReactNode } from "react";

import { groupByStatus, type EntryTracking } from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import type { EntryView } from "@/lib/month";
import { EntryRow } from "@/components/EntryRow";

import { EntryStatusIcon, EntryStatusText, StatusGroupHeading } from "./EntryStatus";

/**
 * The editable entries of a sheet, each with its status icon left of the
 * name and a status line under it. With bank data they are grouped:
 * "Noch offen" on top, "Bezahlt" / "Eingegangen" below (Edu, 2026-12-18).
 * `extra` adds something to an entry's status line (Rücklagen: the account).
 */
export function EntryList({
  entries,
  section,
  tracking,
  extra,
}: {
  entries: EntryView[];
  section: string;
  tracking: EntryTracking;
  extra?: (entry: EntryView) => ReactNode;
}) {
  return (
    <div>
      {groupByStatus(entries, tracking, section).map((group) => (
        <section key={group.key} aria-label={group.title || undefined} className="mt-5 first:mt-1">
          {group.title && <StatusGroupHeading title={group.title} total={formatEuro(group.total)} />}
          <div className="space-y-0.5">
            {group.entries.map((e) => (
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
        </section>
      ))}
    </div>
  );
}
