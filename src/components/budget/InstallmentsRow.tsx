"use client";

import { useState } from "react";

import type { InstallmentOverview } from "@/lib/installments";
import { formatEuro } from "@/lib/format";
import { cx, Sheet } from "@/components/ui";

import { TileTrigger } from "./TileTrigger";

/** One segment per installment: earlier ones filled, this month's half. */
function Segments({ number, count }: { number: number; count: number }) {
  return (
    <span aria-hidden className="mt-2 flex gap-1">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cx(
            "h-1.5 min-w-0 flex-1 rounded-full",
            i < number - 1 ? "bg-accent" : i === number - 1 ? "bg-accent/45" : "bg-line",
          )}
        />
      ))}
    </span>
  );
}

/**
 * "2 Raten laufen" in the Monat tab (P7, Edu's pick: A + the overview row of
 * C, 2026-12-21): what the running installments cost this month and what is
 * still to pay. A tap opens every installment with its progress. Installments
 * are set on an entry ("Wie oft?" → "Als Rate"); this is only the overview.
 */
export function InstallmentsRow({ overview, monthName }: { overview: InstallmentOverview; monthName: string }) {
  const [open, setOpen] = useState(false);
  const { items, monthTotal, remainingTotal } = overview;
  const title = items.length === 1 ? "1 Rate läuft" : `${items.length} Raten laufen`;
  const detail = `${formatEuro(monthTotal)} im ${monthName} · noch ${formatEuro(remainingTotal)} offen`;
  const lastLabel = items.reduce(
    (latest, i) => (i.count - i.number > latest.left ? { left: i.count - i.number, label: i.lastLabel } : latest),
    { left: -1, label: "" },
  ).label;

  return (
    <>
      <TileTrigger
        anchor="raten"
        label={`${title}: ${detail}. Raten anzeigen`}
        onOpen={() => setOpen(true)}
        className="mt-3 flex-row items-center gap-3"
      >
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-[20px]">
          🧾
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold leading-snug">{title}</span>
          <span className="block text-[13px] text-muted tabular-nums">{detail}</span>
        </span>
        <span aria-hidden className="text-muted">
          ›
        </span>
      </TileTrigger>

      <Sheet open={open} onClose={() => setOpen(false)} title="Raten">
        <p className="mx-1 -mt-1 text-callout text-muted tabular-nums">
          noch {formatEuro(remainingTotal)} offen · letzte im {lastLabel}
        </p>
        <ul className="mt-4 space-y-2.5">
          {items.map((i) => (
            <li key={i.id} className="rounded-tile bg-sunken px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-body font-bold">{i.label}</div>
                  <div className="text-caption text-muted tabular-nums">
                    Rate {i.number} von {i.count} · {formatEuro(i.amount)} · bis {i.lastLabel}
                  </div>
                </div>
                <div className="shrink-0 text-right text-body font-bold tabular-nums">
                  noch {formatEuro(i.remaining)}
                </div>
              </div>
              <Segments number={i.number} count={i.count} />
            </li>
          ))}
        </ul>
        <p className="mx-1 mt-4 text-caption text-muted">
          Zum Ändern den Eintrag in seiner Kategorie öffnen und die Zeile unter dem Namen antippen.
        </p>
      </Sheet>
    </>
  );
}
