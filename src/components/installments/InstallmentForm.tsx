"use client";

import { useState, useTransition, type ReactNode } from "react";

import { parseMoney } from "@/lib/calc";
import { FAILED } from "@/lib/messages";
import { formatAmountInput, formatEuro } from "@/lib/format";
import type { InstallmentColumn, InstallmentInput } from "@/lib/installment-plans";
import {
  addMonths,
  firstMonthOf,
  longMonth,
  MAX_INSTALLMENTS,
  MIN_INSTALLMENTS,
  monthsBetween,
  type YearMonth,
} from "@/lib/installments";
import { LONG_MONTHS } from "@/lib/recurrence";
import { MonthPicker } from "@/components/budget/MonthPicker";
import { Button, Chip, Stepper, TextField } from "@/components/ui";

import { CategoryChips } from "./CategoryChips";
import { refusedText } from "./labels";

/** Installments suggested when nothing names their number. */
const DEFAULT_COUNT = 6;

export type InstallmentDraft = {
  label: string;
  amount: number;
  count: number | null;
  /** Which installment the booking is. */
  number: number;
  columnId: string | null;
};

/**
 * "Neue Rate" (Edu, 2026-12-23), typed before any payment exists or filled
 * from a booking (`draft`): then `month` is the booking's, and instead of the
 * first month the form asks which installment this is.
 */
export function InstallmentForm({
  month,
  columns,
  draft,
  onSave,
  onSaved,
}: {
  /** The running month, or the booking's. */
  month: YearMonth;
  columns: Omit<InstallmentColumn, "budgetLimit">[];
  draft?: InstallmentDraft;
  onSave: (input: InstallmentInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  onSaved: (input: InstallmentInput) => void;
}) {
  const [label, setLabel] = useState(draft?.label ?? "");
  const [amount, setAmount] = useState(draft ? formatAmountInput(draft.amount) : "");
  const [columnId, setColumnId] = useState(
    draft?.columnId ?? (columns.find((c) => c.fixed) ?? columns[0])?.id ?? null,
  );
  const [number, setNumber] = useState(draft?.number ?? 1);
  const [later, setLater] = useState(number > 1);
  const [count, setCount] = useState(draft?.count ?? Math.max(DEFAULT_COUNT, number + 1));
  const [typedFirst, setTypedFirst] = useState(month);
  const [otherMonth, setOtherMonth] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const next = addMonths(month, 1);
  const first = draft ? firstMonthOf(month, number) : typedFirst;
  const last = addMonths(first, count - 1);
  const cents = Math.round((parseMoney(amount) ?? 0) * 100);
  const isFirst = (m: YearMonth) => !otherMonth && monthsBetween(m, typedFirst) === 0;
  const pick = (m: YearMonth) => {
    setOtherMonth(false);
    setTypedFirst(m);
  };

  function save() {
    if (!label.trim() || cents <= 0) return setError("Trag einen Namen und einen Betrag ein.");
    if (!columnId) return setError("Such zuerst eine Kategorie aus.");
    setError(null);
    const input = { label: label.trim(), cents, count, first, dueDay: null, columnId };
    startSaving(async () => {
      try {
        const result = await onSave(input);
        if (result.ok) onSaved(input);
        else setError(refusedText(result.reason));
      } catch {
        setError(FAILED);
      }
    });
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <TextField
        label="Name"
        placeholder="z. B. Handy"
        value={label}
        maxLength={80}
        autoComplete="off"
        onChange={(e) => setLabel(e.target.value)}
      />
      <TextField
        label="Betrag pro Rate"
        placeholder="0,00 €"
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <Stepper
        label="Wie viele Raten insgesamt?"
        value={count}
        min={Math.max(MIN_INSTALLMENTS, number)}
        max={MAX_INSTALLMENTS}
        onChange={setCount}
      />

      {draft ? (
        <Question label="Die wievielte Rate ist das?">
          <Chip
            selected={!later}
            onClick={() => {
              setLater(false);
              setNumber(1);
            }}
          >
            Die erste
          </Chip>
          <Chip
            selected={later}
            onClick={() => {
              setLater(true);
              setNumber((n) => Math.min(count, Math.max(2, n)));
            }}
          >
            Eine spätere
          </Chip>
        </Question>
      ) : (
        <Question label="Wann ist die erste Rate?">
          <Chip selected={isFirst(month)} onClick={() => pick(month)}>
            {LONG_MONTHS[month.month - 1]}
          </Chip>
          <Chip selected={isFirst(next)} onClick={() => pick(next)}>
            {LONG_MONTHS[next.month - 1]}
          </Chip>
          <Chip selected={otherMonth} onClick={() => setOtherMonth(true)}>
            Anderer Monat
          </Chip>
        </Question>
      )}
      {draft && later && (
        <Stepper label="Diese Zahlung ist Rate Nummer" value={number} min={2} max={count} onChange={setNumber} />
      )}
      {!draft && otherMonth && (
        <div>
          <MonthPicker label="Monat der ersten Rate" value={typedFirst} onChange={setTypedFirst} />
        </div>
      )}

      <CategoryChips columns={columns} value={columnId} onChange={setColumnId} />

      {cents > 0 && (
        <div className="rounded-tile bg-accent/10 px-4 py-3 text-callout text-ink">
          <p className="font-bold tabular-nums">
            {count} × {formatEuro(cents / 100)} = {formatEuro((count * cents) / 100)}
          </p>
          <p className="mt-0.5">
            {first.year === last.year ? LONG_MONTHS[first.month - 1] : longMonth(first)} bis {longMonth(last)}.{" "}
            {draft
              ? number === count
                ? "Das ist die letzte Rate."
                : `Rate ${number} ist schon bezahlt, die nächsten erkennt die App selbst.`
              : "Kommt die Zahlung vom Konto, hakt die App die Rate selbst ab."}
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="mx-1 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={saving || columns.length === 0}>
        {saving ? "Speichert …" : draft ? "Rate anlegen und zuordnen" : "Rate anlegen"}
      </Button>
    </form>
  );
}

function Question({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mx-1 text-callout font-semibold text-muted">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}
