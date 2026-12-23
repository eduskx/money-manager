"use client";

import { useState } from "react";

import { parseAmount } from "@/lib/calc";
import { MAX_SPLIT_PARTS, remainderCents, targetKey, type SplitTarget } from "@/lib/split";
import type { ColumnOption, SplitPartView } from "@/lib/transactions";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

import { formatDay, formatSigned } from "./labels";
import { useSectionLabels } from "@/components/SectionLabelsProvider";
import type { SectionLabels } from "@/lib/section-labels";

export type SplitSheetTarget = {
  id: string;
  title: string;
  amount: number;
  currency: string;
  date?: string;
  /** Month the parts go into (the list's month). */
  year: number;
  month: number;
  columns: ColumnOption[] | null;
  /** Parts of an existing split, to edit or undo it. */
  split: SplitPartView[] | null;
};

type Row = { key: string; text: string };

function options(columns: ColumnOption[] | null, sections: SectionLabels) {
  return [
    ...(columns ?? []).map((c) => ({ key: `c:${c.id}`, label: c.name, target: { kind: "column", columnId: c.id } as SplitTarget })),
    ...(["INCOME", "RUECKLAGE"] as const).map((section) => ({
      key: `s:${section}`,
      label: sections[section].one,
      target: { kind: "section", section } as SplitTarget,
    })),
  ];
}

function toCents(text: string): number | null {
  const value = parseAmount(text);
  return value === null ? null : Math.round(Math.abs(value) * 100);
}

function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(cents / 100);
}

function initialRows(t: SplitSheetTarget, sections: SectionLabels): Row[] {
  const known = new Set(options(t.columns, sections).map((o) => o.key));
  const existing = (t.split ?? []).filter((p) => p.target && known.has(targetKey(p.target)));
  if (existing.length >= 2) {
    return existing.map((p) => ({
      key: targetKey(p.target!),
      text: Math.abs(p.amount).toFixed(2).replace(".", ","),
    }));
  }
  const all = options(t.columns, sections);
  // Money out goes into categories, money in starts with "Einnahme".
  const first = t.amount > 0 ? "s:INCOME" : (all[0]?.key ?? "s:INCOME");
  const second = all.find((o) => o.key !== first)?.key ?? "s:RUECKLAGE";
  return [
    { key: first, text: "" },
    { key: second, text: "" },
  ];
}

/**
 * Splits one transaction across categories: a category and a share per
 * row, the last row gets what is left, so the parts always add up.
 */
export function SplitSheet({
  target,
  busy,
  onClose,
  onSave,
  onUndo,
}: {
  target: SplitSheetTarget | null;
  busy: boolean;
  onClose: () => void;
  onSave: (parts: { target: SplitTarget; cents: number }[]) => void;
  onUndo: () => void;
}) {
  return (
    <Sheet open={target !== null} onClose={onClose} title="Auf Kategorien aufteilen">
      {target && <SplitForm key={target.id} t={target} busy={busy} onSave={onSave} onUndo={onUndo} />}
    </Sheet>
  );
}

function SplitForm({
  t,
  busy,
  onSave,
  onUndo,
}: {
  t: SplitSheetTarget;
  busy: boolean;
  onSave: (parts: { target: SplitTarget; cents: number }[]) => void;
  onUndo: () => void;
}) {
  const sections = useSectionLabels();
  const [rows, setRows] = useState<Row[]>(() => initialRows(t, sections));
  const all = options(t.columns, sections);
  const totalCents = Math.round(t.amount * 100);
  const head = rows.slice(0, -1);
  const headCents = head.map((r) => toCents(r.text));
  const rest = remainderCents(totalCents, headCents.map((c) => c ?? 0));
  const duplicate = new Set(rows.map((r) => r.key)).size !== rows.length;
  const missing = headCents.some((c) => c === null || c <= 0);

  const problem = duplicate
    ? "Jede Kategorie nur einmal."
    : missing
      ? "Trag bei jeder Zeile außer der letzten einen Betrag ein."
      : rest <= 0
        ? "Zusammen ist das mehr als der Umsatz."
        : null;

  const update = (i: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const addRow = () => {
    const used = new Set(rows.map((r) => r.key));
    const free = all.find((o) => !used.has(o.key));
    if (!free) return;
    // The new row becomes the last one and takes the rest; the old last row gets a field.
    setRows((prev) => [
      ...prev.slice(0, -1),
      { ...prev[prev.length - 1], text: rest > 0 ? (rest / 100).toFixed(2).replace(".", ",") : "" },
      { key: free.key, text: "" },
    ]);
  };

  const removeRow = (i: number) => setRows((prev) => prev.filter((_, j) => j !== i));

  const save = () => {
    if (problem) return;
    const cents = [...headCents.map((c) => c ?? 0), rest];
    onSave(rows.map((r, i) => ({ target: all.find((o) => o.key === r.key)!.target, cents: cents[i] })));
  };

  const shares = [...headCents.map((c) => Math.max(0, c ?? 0)), Math.max(0, rest)];
  const totalAbs = Math.abs(totalCents) || 1;

  return (
    <>
      <p className="mx-1 -mt-1 text-caption text-muted tabular-nums">
        {t.title} · {formatSigned(t.amount, t.currency)}{t.date && ` · ${formatDay(t.date)}`}
      </p>

      <ul className="mt-4 space-y-2.5">
        {rows.map((r, i) => {
          const last = i === rows.length - 1;
          return (
            <li key={i} className="flex min-w-0 items-center gap-2">
              <select
                aria-label={`Kategorie ${i + 1}`}
                value={r.key}
                disabled={busy}
                onChange={(e) => update(i, { key: e.target.value })}
                className={cx(
                  "min-h-12 min-w-0 flex-1 rounded-field border border-line bg-sunken px-3 text-body font-semibold text-ink",
                  focusRing,
                )}
              >
                {all.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
              {last ? (
                <output
                  aria-label={`Rest für Kategorie ${i + 1}`}
                  className={cx(
                    "grid min-h-12 w-30 shrink-0 place-items-center justify-end rounded-field border border-dashed border-line px-3 text-body font-semibold tabular-nums",
                    rest > 0 ? "text-muted" : "text-warning",
                  )}
                >
                  {formatCents(Math.max(0, rest), t.currency)}
                </output>
              ) : (
                <input
                  aria-label={`Betrag für Kategorie ${i + 1}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0,00"
                  value={r.text}
                  disabled={busy}
                  onChange={(e) => update(i, { text: e.target.value })}
                  className={cx(
                    "min-h-12 w-30 shrink-0 rounded-field border border-line bg-sunken px-3 text-right text-body font-semibold text-ink tabular-nums",
                    "placeholder:text-faint outline-none focus:border-accent focus:ring-2 focus:ring-accent/25",
                  )}
                />
              )}
              {rows.length > 2 && (
                <button
                  type="button"
                  aria-label={`Zeile ${i + 1} entfernen`}
                  onClick={() => removeRow(i)}
                  disabled={busy}
                  className={cx("grid h-11 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken", focusRing)}
                >
                  ✕
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mx-1 mt-1.5 text-right text-caption text-muted">Den Rest rechnet die App aus.</p>

      {rows.length < Math.min(MAX_SPLIT_PARTS, all.length) && (
        <Button variant="ghost" size="sm" className="mt-1 -ml-2" onClick={addRow} disabled={busy}>
          + Weitere Kategorie
        </Button>
      )}

      <div aria-hidden className="mt-4 flex h-2.5 gap-1 overflow-hidden rounded-full">
        {shares.map((c, i) =>
          c > 0 ? (
            <span
              key={i}
              className="rounded-full bg-accent"
              style={{ flexGrow: c / totalAbs, opacity: 1 - (i / shares.length) * 0.6 }}
            />
          ) : null,
        )}
      </div>

      {problem && (
        <p role="status" className="mx-1 mt-3 text-caption text-warning">
          {problem}
        </p>
      )}

      <Button block className="mt-4" onClick={save} disabled={busy || problem !== null}>
        Aufteilen
      </Button>
      {t.split && (
        <Button variant="ghost" block className="mt-2" onClick={onUndo} disabled={busy}>
          Aufteilung aufheben
        </Button>
      )}
    </>
  );
}
