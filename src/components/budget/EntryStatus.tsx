"use client";

import { useState, useTransition } from "react";

import { setEntryDueDay } from "@/lib/actions";
import {
  entryStatusView,
  type EntryTracking,
  type StatusKind,
  type StatusTone,
} from "@/lib/entry-pill";
import { IconCalendar, IconCheck } from "@/components/icons";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

const TEXT_TONE: Record<StatusTone, string> = {
  positive: "text-muted",
  warning: "text-warning",
  muted: "text-muted",
};

export type StatusEntry = {
  id: string;
  label: string;
  section: string;
  amount: number;
  dueDay: number | null;
  matchKey: string | null;
  paid: number;
};

/** The round mark itself: filled check = paid, ! = overdue, half = partly paid. */
function StatusMark({ kind }: { kind: StatusKind }) {
  const ring = "grid h-6 w-6 place-items-center rounded-full";
  switch (kind) {
    case "paid":
      return (
        <span className={cx(ring, "bg-positive text-surface")}>
          <IconCheck className="h-3.5 w-3.5 [stroke-width:3]" />
        </span>
      );
    case "overdue":
      return (
        <span
          className={cx(
            ring,
            "border-2 border-warning text-[13px] font-extrabold text-warning",
          )}
        >
          !
        </span>
      );
    case "partial":
      return (
        <span className={cx(ring, "overflow-hidden border-2 border-positive")}>
          <span className="h-full w-full bg-[linear-gradient(90deg,var(--positive)_50%,transparent_50%)]" />
        </span>
      );
    case "open":
      return <span className={cx(ring, "border-2 border-faint")} />;
    case "plan":
      return <IconCalendar className="h-5 w-5 text-faint" />;
  }
}

/**
 * Paid / open status of a plan entry as an icon left of its name (Edu's pick
 * 2026-12-18, replaces the pill). A tap opens the due-day picker, where the
 * day is set for this item in every month from here on.
 */
export function EntryStatusIcon({
  entry,
  tracking,
}: {
  entry: StatusEntry;
  tracking: EntryTracking;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const view = entryStatusView(entry, tracking);

  function choose(day: number | null) {
    const fd = new FormData();
    fd.set("id", entry.id);
    fd.set("day", day === null ? "" : String(day));
    startTransition(async () => {
      await setEntryDueDay(fd);
      setOpen(false);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${entry.label}: ${view.text}. Termin festlegen`}
        className={cx(
          "grid h-11 w-11 shrink-0 place-items-center rounded-full",
          focusRing,
        )}
      >
        <StatusMark kind={view.kind} />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={entry.label}>
        <p className="mx-1 text-callout text-muted">
          An welchem Tag wird der Eintrag jeden Monat fällig?
        </p>
        <div
          role="group"
          aria-label="Tag im Monat"
          className="mt-3 grid grid-cols-7 gap-1.5"
        >
          {DAYS.map((day) => {
            const on = entry.dueDay === day;
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                disabled={pending}
                onClick={() => choose(day)}
                className={cx(
                  "h-11 rounded-field text-callout font-semibold tabular-nums transition-colors duration-(--motion-fast)",
                  on
                    ? "bg-accent text-on-accent"
                    : "bg-sunken text-ink hover:bg-line",
                  focusRing,
                )}
              >
                {day}
              </button>
            );
          })}
        </div>
        <p className="mx-1 mt-3 text-caption text-muted">
          Gilt auch für den Standardplan und spätere Monate. Kommt die Buchung
          bis zu 5 Tage früher, zählt sie trotzdem für den Monat, in dem sie
          fällig ist.
        </p>
        {entry.matchKey && (
          <div className="mt-3 rounded-tile bg-sunken px-3.5 py-3">
            <div className="text-caption text-muted">Erkannt an</div>
            <div className="text-body font-bold break-words uppercase">
              {entry.matchKey}
            </div>
          </div>
        )}
        {entry.dueDay !== null && (
          <Button
            variant="outline"
            block
            className="mt-4"
            disabled={pending}
            onClick={() => choose(null)}
          >
            Kein fester Termin
          </Button>
        )}
      </Sheet>
    </>
  );
}

/** The short line under the name: "bezahlt", "fällig am 20. · überfällig" … */
export function EntryStatusText({
  entry,
  tracking,
}: {
  entry: StatusEntry;
  tracking: EntryTracking;
}) {
  const view = entryStatusView(entry, tracking);
  return (
    <span className={cx("text-caption", TEXT_TONE[view.tone])}>
      {view.text}
    </span>
  );
}

/** One line above the list: "NOCH OFFEN · 192,48 €". The list itself is not reordered. */
export function OpenTotalLine({ total }: { total: string }) {
  return (
    <p className="mx-1 mb-1 text-micro font-bold tracking-[0.12em] text-muted uppercase">
      Noch offen · <span className="tabular-nums">{total}</span>
    </p>
  );
}
