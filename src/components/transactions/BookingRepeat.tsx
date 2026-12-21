"use client";

import { useState, useTransition } from "react";

import { countMonths, repeatLabel, sameMonth, shiftMonth, type BookingDetail } from "@/lib/booking-detail";
import { stopRepeating } from "@/lib/booking-detail-actions";
import { formatEuro } from "@/lib/format";
import { installmentSpan, MAX_INSTALLMENTS, MIN_INSTALLMENTS } from "@/lib/installments";
import { createPlanFromBooking } from "@/lib/plan-from-booking-actions";
import { REPEAT_OPTIONS, type RepeatMonths } from "@/lib/recurrence";
import { categoryIcon } from "@/components/budget/column-status";
import { InstallmentSegments } from "@/components/budget/InstallmentSegments";
import { Button, Chip, Stepper, TextField } from "@/components/ui";

import { Group, OptionRow } from "./BookingRows";

export const PLAN_FAILED: Record<string, string> = {
  "not-found": "Aus diesem Umsatz kann kein fester Betrag werden.",
  "no-category": "Such zuerst eine Kategorie aus.",
  "estimate-category": "Diese Kategorie hat einen Richtwert. Such eine mit festen Beträgen aus.",
  "name-taken": "Einen Eintrag mit diesem Namen gibt es dort schon. Gib ihm einen anderen.",
  "not-due": "Dieser Monat liegt außerhalb der Raten.",
  invalid: "Prüf bitte deine Angaben.",
  forbidden: "Du darfst hier nichts ändern.",
};

type Mode = "no" | RepeatMonths | "rate";

/** Installments suggested when nothing names their number. */
const DEFAULT_COUNT = 6;

/**
 * "Wiederholt sich" of a booking (T2, Edu's pick A, 2026-12-22): makes the
 * plan entry it pays repeat, or an installment that ends. The app fills in
 * what it knows: the number from the bank text, earlier bookings as paid
 * installments, the booking's day as the due day.
 */
export function BookingRepeat({
  detail,
  startWithRate,
  onSaved,
}: {
  detail: BookingDetail;
  /** Opened via "Als Rate": preselected. */
  startWithRate: boolean;
  onSaved: (message: string) => void;
}) {
  const { repeat, rateHint: hint, month } = detail;
  const [mode, setMode] = useState<Mode>(
    startWithRate || repeat?.installment ? "rate" : (repeat?.every ?? "no"),
  );
  // Categories with fixed amounts; a Richtwert has no entries that count.
  const columns = (detail.months.find((m) => sameMonth(m, month))?.columns ?? []).filter((c) => c.budgetLimit === null);
  const placed = detail.place?.kind === "column" ? detail.place.columnId : null;
  const fits = columns.some((c) => c.id === placed);
  const [columnId, setColumnId] = useState<string | null>(
    fits ? placed : (columns.find((c) => c.fixed) ?? (columns.length === 1 ? columns[0] : undefined))?.id ?? null,
  );
  const known = repeat?.installment;
  const [number, setNumber] = useState(Math.max(1, countMonths(known?.first ?? hint.first, month)));
  const [count, setCount] = useState(known?.count ?? hint.count ?? Math.max(DEFAULT_COUNT, number + 1));
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  const cents = Math.round(Math.abs(detail.amount) * 100);
  const first = shiftMonth(month, 1 - number);
  const left = ((count - number) * cents) / 100;

  function save() {
    if (mode === "no") {
      if (!repeat) return onSaved("Wiederholt sich nicht");
      const what = detail.entryLabel ? `„${detail.entryLabel}“` : "Den Eintrag";
      if (
        !window.confirm(
          `${what} aus diesem Monat, allen späteren Monaten und der Monatsgrundlage entfernen? Die Umsätze bleiben.`,
        )
      ) {
        return;
      }
    }
    setError(null);
    startTransition(async () => {
      if (mode === "no") {
        if (await stopRepeating(detail.id)) onSaved("Wiederholt sich nicht mehr");
        else setError(PLAN_FAILED["not-found"]);
        return;
      }
      const result = await createPlanFromBooking({
        transactionId: detail.id,
        columnId: columnId ?? undefined,
        label: name?.trim() || undefined,
        dueDay: repeat ? repeat.dueDay : Number(detail.date.slice(8, 10)),
        schedule: mode === "rate" ? { kind: "installment", count, first } : { kind: "repeat", every: mode },
      });
      if (result.ok) {
        onSaved(mode === "rate" ? `Als Rate ${number} von ${count} gespeichert` : `${repeatLabel(mode)} gespeichert`);
        return;
      }
      setError(PLAN_FAILED[result.reason]);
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
        {option("rate", "Als Rate")}
      </Group>

      {mode === "rate" && (
        <>
          <div className="mt-4 space-y-4">
            <Stepper
              label="Wie viele Raten insgesamt?"
              value={count}
              min={Math.max(MIN_INSTALLMENTS, number)}
              max={MAX_INSTALLMENTS}
              onChange={setCount}
            />
            <Stepper label="Die wievielte ist diese?" value={number} min={1} max={count} onChange={setNumber} />
          </div>
          <div className="mt-4 rounded-card bg-accent/12 px-4 py-3.5 text-callout">
            <p>
              <span className="font-bold">
                Rate {number} von {count}
              </span>{" "}
              ·{" "}
              {installmentSpan({
                installmentCount: count,
                installmentFromYear: first.year,
                installmentFromMonth: first.month,
              })}
            </p>
            <p>
              {left > 0 ? `Danach sind noch ${formatEuro(left)} offen.` : "Das ist die letzte Rate."}
              {!known && hint.earlier > 0 && number === countMonths(hint.first, month)
                ? hint.earlier === 1
                  ? " Eine frühere Zahlung hat die App gefunden."
                  : ` ${hint.earlier} frühere Zahlungen hat die App gefunden.`
                : ""}
            </p>
            <InstallmentSegments number={number} count={count} paid className="mt-2.5" />
          </div>
        </>
      )}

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
