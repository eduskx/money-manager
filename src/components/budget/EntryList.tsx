import { useState, type ReactNode } from "react";

import { openTotal, splitPaid, type EntryTracking } from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import type { EntryView } from "@/lib/month";
import {
  installmentLabel,
  installmentNumber,
  installmentOffText,
  installmentSpan,
  isInstallment,
} from "@/lib/installments";
import { nextDueText, repeatBadge } from "@/lib/recurrence";
import { EntryRow } from "@/components/EntryRow";
import { cx, focusRing } from "@/components/ui";

import { GroupHeading } from "./GroupHeading";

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
 * "Rate 2 von 6" next to an installment (P7) and one segment per
 * installment below: paid ones filled, this month's half until it is paid.
 */
function InstallmentBadge({ entry, tracking }: { entry: EntryView; tracking: EntryTracking }) {
  if (!tracking) return null;
  const label = installmentLabel(entry, tracking.month);
  const k = installmentNumber(entry, tracking.month);
  if (!label || k === null || !isInstallment(entry)) return null;
  const paidNow = entry.paid >= entry.amount;
  return (
    <>
      <span className="rounded-full bg-accent/12 px-2 py-0.5 text-caption font-semibold text-accent">
        {label}
      </span>
      <span aria-hidden className="order-last mt-0.5 flex basis-full gap-1">
        {Array.from({ length: entry.installmentCount }, (_, i) => (
          <span
            key={i}
            className={cx(
              "h-1.5 min-w-0 flex-1 rounded-full",
              i < k - 1 || (i === k - 1 && paidNow) ? "bg-accent" : i === k - 1 ? "bg-accent/45" : "bg-sunken",
            )}
          />
        ))}
      </span>
    </>
  );
}

/**
 * The editable entries of a sheet in their own order, each with its status
 * icon left of the name and a status line under it. With bank data one line
 * on top sums what is still open; the list is never regrouped by status
 * (Edu, 2026-12-19). `extra` adds something to an entry's status line
 * (Rücklagen: the account). `recurring` = a category with fixed amounts:
 * the status line asks "Wie oft?" (interval or installments, P7).
 *
 * `split` (the sheet lists its bookings above, Edu's pick B 2026-12-21):
 * a paid entry already shows as the pill on its booking, so only what is
 * still expected is listed ("Noch erwartet"); the paid ones stay editable
 * behind "Bezahlte Einträge".
 */
export function EntryList({
  entries,
  tracking,
  extra,
  recurring = false,
  split = false,
}: {
  entries: EntryView[];
  tracking: EntryTracking;
  extra?: (entry: EntryView) => ReactNode;
  recurring?: boolean;
  split?: boolean;
}) {
  const [showPaid, setShowPaid] = useState(false);
  const open = openTotal(entries, tracking);
  const row = (e: EntryView) => (
    <StatusEntryRow key={e.id} entry={e} tracking={tracking} extra={extra} recurring={recurring} />
  );

  if (!split) {
    return (
      <div className="mt-1">
        {open !== null && open > 0 && <OpenTotalLine total={formatEuro(open)} />}
        <div className="space-y-0.5">{entries.map(row)}</div>
      </div>
    );
  }

  const { expected, paid } = splitPaid(entries, tracking);
  return (
    <div className="mt-1">
      {expected.length > 0 && (
        <>
          <GroupHeading label="Noch erwartet" count={formatEuro(open ?? 0)} />
          <div className="space-y-0.5">{expected.map(row)}</div>
        </>
      )}
      {paid.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showPaid}
            onClick={() => setShowPaid((v) => !v)}
            className={cx(
              "mx-1 mt-3 inline-flex min-h-11 items-center rounded-field px-1 text-callout font-semibold text-accent",
              focusRing,
            )}
          >
            {showPaid
              ? "Bezahlte Einträge ausblenden"
              : `${paid.length} ${paid.length === 1 ? "bezahlter Eintrag" : "bezahlte Einträge"} bearbeiten`}
          </button>
          {showPaid && <div className="space-y-0.5">{paid.map(row)}</div>}
        </>
      )}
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
          {recurring && <InstallmentBadge entry={e} tracking={tracking} />}
          <EntryStatusText entry={tick.shown} tracking={tracking} recurring={recurring} />
          {extra?.(e)}
        </span>
      }
    />
  );
}

/** Why an item does not count here: next due month, or the installment range. */
function notDueText(e: EntryView, year: number | null, month: number | null): string | null {
  if (!isInstallment(e)) return nextDueText(e, year, month);
  if (year === null || month === null) return `Rate · ${installmentSpan(e)}`;
  return installmentOffText(e, { year, month });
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
                {notDueText(e, year, month)}
                {month !== null && " · zählt jetzt 0 €"}
              </span>
            </span>
          }
        />
      ))}
    </div>
  );
}
