import type { ReactNode } from "react";

import { openTotal, type EntryTracking } from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import type { EntryView } from "@/lib/month";
import { nextDueText, repeatBadge } from "@/lib/recurrence";
import { EntryRow } from "@/components/EntryRow";

import { EntryStatusIcon, EntryStatusText, OpenTotalLine, useMarkedPaid } from "./EntryStatus";

/** "jährlich" / "alle 3 Monate" next to a Fixkosten item that is not monthly. */
function RepeatBadge({ entry }: { entry: EntryView }) {
  const badge = repeatBadge(entry);
  if (!badge) return null;
  return (
    <span className="rounded-full bg-accent/12 px-2 py-0.5 text-caption font-semibold text-accent">
      {badge}
    </span>
  );
}

/**
 * The editable entries of a sheet in their own order, each with its status
 * icon left of the name and a status line under it. With bank data one line
 * on top sums what is still open; the list is never regrouped by status
 * (Edu, 2026-12-19). `extra` adds something to an entry's status line
 * (Rücklagen: the account). `recurring` = Fixkosten: the icon asks "Wie oft?".
 */
export function EntryList({
  entries,
  tracking,
  extra,
  recurring = false,
}: {
  entries: EntryView[];
  tracking: EntryTracking;
  extra?: (entry: EntryView) => ReactNode;
  recurring?: boolean;
}) {
  const open = openTotal(entries, tracking);
  return (
    <div className="mt-1">
      {open !== null && open > 0 && <OpenTotalLine total={formatEuro(open)} />}
      <div className="space-y-0.5">
        {entries.map((e) => (
          <StatusEntryRow key={e.id} entry={e} tracking={tracking} extra={extra} recurring={recurring} />
        ))}
      </div>
    </div>
  );
}

/** One entry with its status icon and line, sharing the tick by hand. */
function StatusEntryRow({
  entry: e,
  tracking,
  extra,
  recurring,
}: {
  entry: EntryView;
  tracking: EntryTracking;
  extra?: (entry: EntryView) => ReactNode;
  recurring: boolean;
}) {
  const tick = useMarkedPaid(e);
  return (
    <EntryRow
      id={e.id}
      label={e.label}
      amount={e.amount}
      formula={e.formula}
      leading={<EntryStatusIcon entry={e} tracking={tracking} recurring={recurring} tick={tick} />}
      status={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {recurring && <RepeatBadge entry={e} />}
          <EntryStatusText entry={tick.shown} tracking={tracking} recurring={recurring} />
          {extra?.(e)}
        </span>
      }
    />
  );
}

/**
 * Fixkosten items not due in this month (Edu's pick A): dimmed, "nächste:
 * März · zählt jetzt 0 €". Still editable, the amount is what they cost in
 * their due month.
 */
export function NotDueList({
  entries,
  tracking,
}: {
  entries: EntryView[];
  tracking: EntryTracking;
}) {
  const year = tracking?.month.year ?? null;
  const month = tracking?.month.month ?? null;
  return (
    <div className="mt-1 space-y-0.5 opacity-70">
      {entries.map((e) => (
        <EntryRow
          key={e.id}
          id={e.id}
          label={e.label}
          amount={e.amount}
          formula={e.formula}
          leading={<EntryStatusIcon entry={e} tracking={tracking} recurring notDue />}
          status={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <RepeatBadge entry={e} />
              <span className="text-caption text-muted">
                {nextDueText(e, year, month)}
                {month !== null && " · zählt jetzt 0 €"}
              </span>
            </span>
          }
        />
      ))}
    </div>
  );
}
