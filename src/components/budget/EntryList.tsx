import { useState, type ReactNode } from "react";

import { openTotal, splitPaid, type EntryTracking } from "@/lib/entry-pill";
import { formatAmountInput, formatEuro } from "@/lib/format";
import type { EntryView } from "@/lib/month";
import {
  installmentNumber,
  installmentOffText,
  installmentSpan,
  isInstallment,
} from "@/lib/installments";
import { nextDueText, repeatBadge } from "@/lib/recurrence";
import { EntryRow } from "@/components/EntryRow";
import { IconChevronRight } from "@/components/icons";
import { InstallmentSheet } from "@/components/installments/InstallmentSheet";
import { cx, focusRing } from "@/components/ui";

import { GroupHeading } from "./GroupHeading";
import { InstallmentSegments } from "./InstallmentSegments";
import { TileTrigger } from "./TileTrigger";

import { EntryStatusIcon, EntryStatusText, OpenTotalLine, useMarkedPaid } from "./EntryStatus";

/** "jährlich" / "alle 3 Monate" beside an item that is not due this month. */
function RepeatBadge({ entry }: { entry: EntryView }) {
  const badge = repeatBadge(entry);
  if (!badge) return null;
  return (
    <span className="rounded-full bg-accent/12 px-2 py-0.5 text-caption font-semibold text-accent">
      {badge}
    </span>
  );
}

/** One segment per installment under the entry (P7); the "Rate 2 von 6" pill is the button beside it. */
function InstallmentBar({ entry, tracking }: { entry: EntryView; tracking: EntryTracking }) {
  const number = tracking && installmentNumber(entry, tracking.month);
  if (!number || !isInstallment(entry)) return null;
  return (
    <InstallmentSegments
      number={number}
      count={entry.installmentCount}
      paid={entry.paid >= entry.amount}
      className="order-last mt-0.5 basis-full"
    />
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
  if (e.followsInstallment) {
    return (
      <InstallmentEntryRow entry={e} tracking={tracking}>
        <EntryStatusIcon entry={e} tracking={tracking} recurring tick={tick} />
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <InstallmentBar entry={e} tracking={tracking} />
          <EntryStatusText entry={tick.shown} tracking={tracking} recurring />
        </span>
      </InstallmentEntryRow>
    );
  }
  return (
    <EntryRow
      id={e.id}
      label={e.label}
      amount={e.amount}
      formula={e.formula}
      leading={<EntryStatusIcon entry={e} tracking={tracking} recurring={recurring} tick={tick} />}
      status={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {recurring && <InstallmentBar entry={e} tracking={tracking} />}
          <EntryStatusText entry={tick.shown} tracking={tracking} recurring={recurring} />
          {extra?.(e)}
        </span>
      }
    />
  );
}

/**
 * An entry that follows its Rate: not editable here, a tap opens the Rate,
 * where a change applies everywhere. Children: the status icon and line.
 */
function InstallmentEntryRow({
  entry: e,
  tracking,
  children: [icon, status],
}: {
  entry: EntryView;
  tracking: EntryTracking;
  children: [ReactNode, ReactNode];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 items-start">
      {icon}
      <div className="min-w-0 flex-1">
        <TileTrigger
          bare
          anchor={`rate-${e.id}`}
          label={`${e.label}, ${formatEuro(e.amount)}. Rate anzeigen`}
          onOpen={() => setOpen(true)}
          className={cx("flex min-h-11 min-w-0 items-center gap-2 rounded-field px-2 text-base hover:bg-ink/5", focusRing)}
        >
          <span className="min-w-0 flex-1 truncate">{e.label}</span>
          <span className="shrink-0 tabular-nums">{formatAmountInput(e.amount)}</span>
          <IconChevronRight className="mx-2.5 h-4 w-4 shrink-0 text-muted" />
        </TileTrigger>
        <div className="-mt-1.5 min-w-0 px-2 pb-1">{status}</div>
      </div>
      {open && e.installmentId && (
        <InstallmentSheet
          id={e.installmentId}
          name={e.label}
          entry={tracking?.active ? e : null}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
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
    <div className="mt-1 space-y-0.5 opacity-85">
      {entries.map((e) => {
        const icon = <EntryStatusIcon entry={e} tracking={tracking} recurring notDue />;
        const status = (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <RepeatBadge entry={e} />
            <span className="text-caption text-muted">
              {notDueText(e, year, month)}
              {month !== null && " · zählt jetzt 0 €"}
            </span>
          </span>
        );
        return e.followsInstallment ? (
          <InstallmentEntryRow key={e.id} entry={e} tracking={tracking}>
            {icon}
            {status}
          </InstallmentEntryRow>
        ) : (
          <EntryRow
            key={e.id}
            id={e.id}
            label={e.label}
            amount={e.amount}
            formula={e.formula}
            leading={icon}
            status={status}
          />
        );
      })}
    </div>
  );
}
