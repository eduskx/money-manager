"use client";

import { useState, useTransition } from "react";

import { repeatLabel, sameMonth, type BookingDetail } from "@/lib/booking-detail";
import { stopRepeating } from "@/lib/booking-detail-actions";
import { createPlanFromBooking } from "@/lib/plan-from-booking-actions";
import { REPEAT_OPTIONS, type RepeatMonths } from "@/lib/recurrence";
import { categoryIcon } from "@/components/budget/column-status";
import { refusedText } from "@/components/installments/labels";
import { askConfirm, Button, Chip, TextField } from "@/components/ui";

import { Group, OptionRow } from "./BookingRows";

type Mode = "no" | RepeatMonths;

/**
 * "Wiederholt sich" of a booking (T2, Edu's pick A, 2026-12-22): makes the
 * plan entry it pays repeat, due on the booking's day. A Rate, which ends,
 * has its own row (`BookingInstallment`).
 */
export function BookingRepeat({
  detail,
  onSaved,
}: {
  detail: BookingDetail;
  onSaved: (message: string) => void;
}) {
  const { repeat, month } = detail;
  const [mode, setMode] = useState<Mode>(repeat?.every ?? "no");
  // Categories with fixed amounts; a Richtwert has no entries that count.
  const columns = (detail.months.find((m) => sameMonth(m, month))?.columns ?? []).filter((c) => c.budgetLimit === null);
  const placed = detail.place?.kind === "column" ? detail.place.columnId : null;
  const fits = columns.some((c) => c.id === placed);
  const [columnId, setColumnId] = useState<string | null>(
    fits ? placed : (columns.find((c) => c.fixed) ?? (columns.length === 1 ? columns[0] : undefined))?.id ?? null,
  );
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  async function save() {
    if (mode === "no") {
      if (!repeat) return onSaved("Wiederholt sich nicht");
      const yes = await askConfirm({
        title: detail.entryLabel ? `„${detail.entryLabel}“ entfernen?` : "Den Eintrag entfernen?",
        text: "Er verschwindet ab diesem Monat und aus der Monatsgrundlage. Deine Umsätze bleiben.",
        action: "Entfernen",
      });
      if (!yes) return;
    }
    setError(null);
    startTransition(async () => {
      if (mode === "no") {
        if (await stopRepeating(detail.id)) onSaved("Wiederholt sich nicht mehr");
        else setError(refusedText("not-found"));
        return;
      }
      const result = await createPlanFromBooking({
        transactionId: detail.id,
        columnId: columnId ?? undefined,
        label: name?.trim() || undefined,
        dueDay: repeat ? repeat.dueDay : Number(detail.date.slice(8, 10)),
        schedule: { kind: "repeat", every: mode },
      });
      if (result.ok) {
        onSaved(`${repeatLabel(mode)} gespeichert`);
        return;
      }
      setError(refusedText(result.reason));
      if (result.reason === "name-taken") setName((n) => n ?? detail.entryLabel ?? detail.merchant);
    });
  }

  const option = (m: Mode, label: string) => (
    <OptionRow key={m} label={label} selected={mode === m} busy={busy} onClick={() => setMode(m)} />
  );

  return (
    <>
      <Group>
        {option("no", "Nein")}
        {REPEAT_OPTIONS.map((every) => option(every, repeatLabel(every)))}
      </Group>

      {mode !== "no" && !fits && (
        <fieldset className="mx-1 mt-4" disabled={busy}>
          <legend className="text-callout font-semibold text-muted">In welche Kategorie?</legend>
          {columns.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {columns.map((c) => (
                <Chip key={c.id} selected={columnId === c.id} onClick={() => setColumnId(c.id)}>
                  <span aria-hidden className="mr-1.5">
                    {categoryIcon(c)}
                  </span>
                  {c.name}
                </Chip>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-callout text-muted">
              In diesem Monat gibt es keine Kategorie mit festen Beträgen. Leg unter „Monat“ eine an.
            </p>
          )}
        </fieldset>
      )}

      {name !== null && mode !== "no" && (
        <TextField
          label="Name des Eintrags"
          className="mx-1 mt-4"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
      )}

      {error && (
        <p role="alert" className="mx-1 mt-3 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}

      <Button block className="mt-4" disabled={busy || (mode !== "no" && !columnId)} onClick={save}>
        Fertig
      </Button>
    </>
  );
}
