"use client";

import { useState } from "react";

import type { ColumnOption, ManualChoice, SplitPartView } from "@/lib/transactions";
import { Button, Chip, SegmentedControl, Sheet } from "@/components/ui";

import { formatDay, formatMonth, formatSigned } from "./labels";

export type AssignTarget = {
  id: string;
  title: string;
  amount: number;
  currency: string;
  date: string;
  /** Month the transaction counts for now (booking month for inbox items). */
  year: number;
  month: number;
  columns: ColumnOption[] | null;
  /** Assigned already: offers "back to the inbox". */
  assigned: boolean;
  /** Parts, when it is split (the list then opens the split sheet). */
  split?: SplitPartView[] | null;
};

function nextMonth(year: number, month: number) {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/**
 * Every option for one transaction: a column, income, savings, ignore,
 * and for money that comes in, the month it counts for (a salary booked on
 * the 28th is often meant for the next month). A tap assigns right away.
 */
export function AssignSheet({
  target,
  onClose,
  onChoose,
  onUnassign,
  onSplit,
  busy,
}: {
  target: AssignTarget | null;
  onClose: () => void;
  onChoose: (choice: ManualChoice, month: { year: number; month: number }) => void;
  onUnassign: () => void;
  /** Opens the split sheet for this transaction in this month. */
  onSplit: (month: { year: number; month: number }, columns: ColumnOption[] | null) => void;
  busy: boolean;
}) {
  const [shift, setShift] = useState<"same" | "next">("same");
  const t = target;
  const month = t ? (shift === "next" ? nextMonth(t.year, t.month) : { year: t.year, month: t.month }) : null;
  // Columns belong to one month; moving to the next month offers no column.
  const columns = shift === "same" ? (t?.columns ?? null) : null;

  return (
    <Sheet open={t !== null} onClose={onClose} title={t?.title ?? "Umsatz"}>
      {t && month && (
        <>
          <p className="mx-1 -mt-1 text-caption text-muted tabular-nums">
            {formatSigned(t.amount, t.currency)} · {formatDay(t.date)}
          </p>

          {t.amount > 0 && (
            <SegmentedControl
              label="Zählt für"
              className="mt-4"
              value={shift}
              onChange={setShift}
              options={[
                { value: "same", label: formatMonth(t.year, t.month) },
                { value: "next", label: formatMonth(nextMonth(t.year, t.month).year, nextMonth(t.year, t.month).month) },
              ]}
            />
          )}

          <fieldset className="mt-5" disabled={busy}>
            <legend className="mx-1 text-caption font-semibold text-muted">Kategorie</legend>
            {columns && columns.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {columns.map((c) => (
                  <Chip key={c.id} onClick={() => onChoose({ kind: "column", columnId: c.id }, month)}>
                    {c.name}
                  </Chip>
                ))}
              </div>
            ) : (
              <p className="mx-1 mt-2 text-callout text-muted">
                {formatMonth(month.year, month.month)} hat keine Kategorien.
              </p>
            )}
          </fieldset>

          <fieldset className="mt-5" disabled={busy}>
            <legend className="mx-1 text-caption font-semibold text-muted">Oder</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <Chip onClick={() => onChoose({ kind: "section", section: "INCOME" }, month)}>Einnahme</Chip>
              <Chip onClick={() => onChoose({ kind: "section", section: "RUECKLAGE" }, month)}>Rücklage</Chip>
              <Chip onClick={() => onChoose({ kind: "ignore" }, month)}>Ignorieren</Chip>
              <Chip onClick={() => onSplit(month, columns)}>Aufteilen …</Chip>
            </div>
          </fieldset>

          {t.assigned && (
            <Button variant="ghost" block className="mt-5" onClick={onUnassign} disabled={busy}>
              Zurück zu „Zu prüfen“
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}
