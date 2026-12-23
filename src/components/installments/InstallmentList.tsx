"use client";

import { useState } from "react";

import { formatEuro } from "@/lib/format";
import type { InstallmentListItem } from "@/lib/installment-plans";
import { longMonth, type YearMonth } from "@/lib/installments";
import { SHORT_MONTHS } from "@/lib/recurrence";
import { GroupHeading } from "@/components/budget/GroupHeading";
import { InstallmentSegments } from "@/components/budget/InstallmentSegments";
import { TileTrigger } from "@/components/budget/TileTrigger";
import { IconCheck, IconChevronRight } from "@/components/icons";

import { InstallmentSheet } from "./InstallmentSheet";
import { installmentPill } from "./labels";

/** Every Rate as a card, paid off ones as short rows; a tap opens it. */
export function InstallmentList({
  items,
  running,
  openId,
}: {
  items: InstallmentListItem[];
  /** The running month. */
  running: YearMonth;
  /** Opened right away (`?rate=`). */
  openId: string | null;
}) {
  const [open, setOpen] = useState(openId);
  const shown = items.find((i) => i.id === open);
  const current = items.filter((i) => i.state !== "done");
  const done = items.filter((i) => i.state === "done");

  return (
    <>
      {current.length > 0 && (
        <section className="mt-6">
          <GroupHeading label="Laufen" count={current.length} />
          <ul className="mt-1.5 space-y-3">
            {current.map((i) => (
              <li key={i.id}>
                <TileTrigger
                  anchor={`rate-${i.id}`}
                  label={`${i.label}: ${installmentPill(i, running)}, ${formatEuro(i.amount)}, ${detailOf(i)}. Rate anzeigen`}
                  onOpen={() => setOpen(i.id)}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="line-clamp-2 min-w-0 flex-1 text-body leading-snug font-bold break-words">{i.label}</span>
                    <span className="shrink-0 rounded-full bg-accent/12 px-2.5 py-0.5 text-caption font-semibold text-accent tabular-nums">
                      {installmentPill(i, running)}
                    </span>
                    <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(i.amount)}</span>
                    <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
                  </span>
                  <InstallmentSegments number={i.number ?? 0} count={i.count} paid={i.paid} className="my-2.5" />
                  <span className="text-caption text-muted tabular-nums">{detailOf(i)}</span>
                </TileTrigger>
              </li>
            ))}
          </ul>
        </section>
      )}
      {done.length > 0 && (
        <section className="mt-6">
          <GroupHeading label="Abbezahlt" count={done.length} />
          <ul className="mt-1.5 space-y-2">
            {done.map((i) => (
              <li key={i.id}>
                <TileTrigger
                  anchor={`rate-${i.id}`}
                  label={`${i.label}: abbezahlt im ${longMonth(i.last)}. Rate anzeigen`}
                  onOpen={() => setOpen(i.id)}
                  className="flex-row items-center gap-2.5"
                >
                  <IconCheck className="h-4 w-4 shrink-0 text-accent [stroke-width:2.6]" />
                  <span className="min-w-0 flex-1 truncate text-body font-bold">{i.label}</span>
                  <span className="shrink-0 text-caption text-muted">
                    {SHORT_MONTHS[i.last.month - 1]} {i.last.year}
                  </span>
                  <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
                </TileTrigger>
              </li>
            ))}
          </ul>
        </section>
      )}
      {shown && <InstallmentSheet key={shown.id} id={shown.id} name={shown.label} onClose={() => setOpen(null)} />}
    </>
  );
}

function detailOf(i: InstallmentListItem): string {
  const left = `noch ${formatEuro(i.remaining)}`;
  // Before the first month nothing can be paid; later "bis" says more.
  return i.state === "upcoming" && i.payments === 0
    ? `${left} · wartet auf die erste Zahlung`
    : `${left} · bis ${longMonth(i.last)} · ${i.columnName}`;
}
