"use client";

import { useState, useTransition } from "react";

import { setEntryDueDay } from "@/lib/actions";
import { entryPill, type EntryTracking, type PillTone } from "@/lib/entry-pill";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

const TONE: Record<PillTone, string> = {
  positive: "bg-positive/15 text-positive",
  warning: "bg-warning/15 text-warning",
  muted: "bg-sunken text-muted",
};

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export type PillEntry = {
  id: string;
  label: string;
  section: string;
  amount: number;
  dueDay: number | null;
  matchKey: string | null;
  paid: number;
};

/**
 * Status of a plan entry under its amount (variant C, Edu's pick): bezahlt,
 * fällig am 20., überfällig … A tap opens the due-day picker, where the day
 * is set for this item in every month from here on.
 */
export function EntryStatusPill({ entry, tracking }: { entry: PillEntry; tracking: EntryTracking }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const pill = entryPill(entry, tracking);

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
        aria-label={`${entry.label}: ${pill.text}. Termin festlegen`}
        className={cx(
          "inline-flex min-h-6 items-center rounded-full px-2 text-micro font-bold tabular-nums",
          TONE[pill.tone],
          focusRing,
        )}
      >
        {pill.text}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={entry.label}>
        <p className="mx-1 text-callout text-muted">An welchem Tag wird der Eintrag jeden Monat fällig?</p>
        <div role="group" aria-label="Tag im Monat" className="mt-3 grid grid-cols-7 gap-1.5">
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
                  on ? "bg-accent text-on-accent" : "bg-sunken text-ink hover:bg-line",
                  focusRing,
                )}
              >
                {day}
              </button>
            );
          })}
        </div>
        <p className="mx-1 mt-3 text-caption text-muted">
          Gilt auch für den Standardplan und spätere Monate. Kommt die Buchung bis zu 5 Tage früher,
          zählt sie trotzdem für den Monat, in dem sie fällig ist.
        </p>
        {entry.matchKey && (
          <div className="mt-3 rounded-tile bg-sunken px-3.5 py-3">
            <div className="text-caption text-muted">Erkannt an</div>
            <div className="text-body font-bold break-words uppercase">{entry.matchKey}</div>
          </div>
        )}
        {entry.dueDay !== null && (
          <Button variant="outline" block className="mt-4" disabled={pending} onClick={() => choose(null)}>
            Kein fester Termin
          </Button>
        )}
      </Sheet>
    </>
  );
}
