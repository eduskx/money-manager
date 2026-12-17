"use client";

import { useState, useTransition, type KeyboardEvent } from "react";

import { setColumnLimit } from "@/lib/actions";
import { formatAmountInput } from "@/lib/format";
import { cx } from "@/components/ui";

/**
 * The amount field of a column's own limit. Saves on blur or Enter; Escape
 * restores the stored value. Formulas work like in every amount field
 * ("=300+100"). An empty field is not saved: clearing the limit happens by
 * switching back to "Summe der Posten".
 */
export function ColumnLimitField({
  columnId,
  limit,
  placeholder,
}: {
  columnId: string;
  limit: number | null;
  /** Shown while empty: the sum of the entries, as a starting point. */
  placeholder: string;
}) {
  const stored = limit === null ? "" : formatAmountInput(limit);
  const [value, setValue] = useState(stored);
  const [, startTransition] = useTransition();

  function save() {
    const raw = value.trim();
    if (!raw || raw === stored) return;
    const fd = new FormData();
    fd.set("id", columnId);
    fd.set("limit", raw);
    startTransition(() => setColumnLimit(fd));
  }

  return (
    <label className="flex items-center justify-between gap-3 rounded-tile bg-sunken px-4 py-3">
      <span className="text-body font-bold">Limit pro Monat</span>
      <span className="relative">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
            if (e.key === "Escape") setValue(stored);
          }}
          className={cx(
            "h-11 w-32 rounded-field border-[1.5px] border-accent bg-surface pr-7 pl-3 text-right text-body font-bold text-ink tabular-nums",
            "outline-none placeholder:font-medium placeholder:text-faint focus-visible:ring-2 focus-visible:ring-accent/30",
          )}
        />
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-body font-bold text-muted">
          €
        </span>
      </span>
    </label>
  );
}
