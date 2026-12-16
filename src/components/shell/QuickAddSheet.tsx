"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";

import { addQuickEntry, importTemplate, loadQuickAddOptions, type QuickAddOptions } from "@/lib/actions";
import { parseMonthParams } from "@/lib/month-params";
import type { QuickAddState, QuickEntryKind } from "@/lib/quick-add";
import { AmountField, Button, Chip, SegmentedControl, Sheet, TextField } from "@/components/ui";

const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

const KINDS = [
  { value: "EXPENSE", label: "Ausgabe" },
  { value: "INCOME", label: "Einnahme" },
] as const;

/**
 * The add sheet behind the "+" button (prototype C). Until imported
 * transactions exist it creates an entry in the month the page shows
 * (?y=&m=, otherwise the current month): an expense in a column or an income.
 * It loads the month's columns when it opens, because the button lives in
 * the layout and does not know the page's data.
 */
export function QuickAddSheet({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const sp = useSearchParams();
  const { year, month } = parseMonthParams({ y: sp.get("y") ?? undefined, m: sp.get("m") ?? undefined });
  const monthLabel = monthLong.format(new Date(year, month - 1));

  const [options, setOptions] = useState<QuickAddOptions | null>(null);
  const [kind, setKind] = useState<QuickEntryKind>("EXPENSE");
  const [columnId, setColumnId] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [state, formAction, saving] = useActionState<QuickAddState, FormData>(addQuickEntry, { status: "idle" });
  // Controlled on purpose: React resets an uncontrolled <form action> after
  // every submit, which would wipe the input when the server says no.
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const handledSave = useRef<number | null>(null);

  // Fresh options every time the sheet opens (the month may have changed).
  useEffect(() => {
    if (!open) return;
    startLoading(async () => {
      const next = await loadQuickAddOptions(year, month);
      setOptions(next);
      if (next.status === "ready") {
        setColumnId((current) =>
          next.columns.some((c) => c.id === current) ? current : (next.columns[0]?.id ?? null),
        );
      }
    });
  }, [open, year, month]);

  // After a successful save: empty the form, close, let the parent toast.
  useEffect(() => {
    if (state.status !== "saved" || handledSave.current === state.at) return;
    handledSave.current = state.at;
    setAmount("");
    setLabel("");
    onSaved();
  }, [state, onSaved]);

  function importMonth() {
    startLoading(async () => {
      const data = new FormData();
      data.set("year", String(year));
      data.set("month", String(month));
      await importTemplate(data);
      setOptions(await loadQuickAddOptions(year, month));
    });
  }

  const columns = options?.status === "ready" ? options.columns : [];
  const noColumns = kind === "EXPENSE" && options?.status === "ready" && columns.length === 0;

  return (
    <Sheet open={open} onClose={onClose} title="Neuer Eintrag">
      <p className="mx-1 -mt-1 mb-4 text-caption text-muted">für {monthLabel}</p>

      {options === null || (loading && options.status !== "ready") ? (
        <div role="status" className="py-10 text-center text-callout text-muted">
          Lädt …
        </div>
      ) : options.status === "readonly" ? (
        <p className="py-6 text-body text-muted">
          Als Betrachter kannst du in diesem Haushalt nichts eintragen.
        </p>
      ) : options.status === "missing" ? (
        <div className="py-2">
          <p className="text-body text-muted">
            {monthLabel} ist noch leer. Hol zuerst die Vorlage in den Monat, dann kannst du eintragen.
          </p>
          <Button block className="mt-4" onClick={importMonth} disabled={loading}>
            {loading ? "Wird angelegt …" : "Vorlage importieren"}
          </Button>
        </div>
      ) : (
        <form action={formAction}>
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="month" value={month} />
          {kind === "EXPENSE" && columnId && <input type="hidden" name="columnId" value={columnId} />}

          <SegmentedControl label="Art des Eintrags" options={KINDS} value={kind} onChange={setKind} />

          <AmountField
            label="Betrag in Euro"
            name="amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="mt-5"
            required
            autoFocus
          />
          <TextField
            label="Wofür"
            name="label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="z. B. Bäcker"
            autoComplete="off"
            required
            className="mt-3"
          />

          {kind === "EXPENSE" && (
            <fieldset className="mt-4">
              <legend className="text-caption font-semibold text-muted">Spalte</legend>
              {noColumns ? (
                <p className="mt-2 text-callout text-muted">Dieser Monat hat noch keine Ausgaben-Spalte. Lege sie im Budget an.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {columns.map((c) => (
                    <Chip key={c.id} selected={c.id === columnId} onClick={() => setColumnId(c.id)}>
                      {c.name}
                    </Chip>
                  ))}
                </div>
              )}
            </fieldset>
          )}

          {state.status === "error" && (
            <p role="alert" className="mt-4 text-callout text-red-700 dark:text-red-400">
              {state.message}
            </p>
          )}

          <Button type="submit" size="lg" block className="mt-5" disabled={saving || noColumns}>
            {saving ? "Wird gespeichert …" : "Speichern"}
          </Button>
        </form>
      )}
    </Sheet>
  );
}
