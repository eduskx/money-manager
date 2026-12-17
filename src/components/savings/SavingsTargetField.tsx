"use client";

import { useState, useTransition, type KeyboardEvent } from "react";

import { setSavingsTarget } from "@/lib/actions";
import { formatAmountInput } from "@/lib/format";
import { cx } from "@/components/ui";

/**
 * The target of a savings goal. Saves on blur or Enter; Escape restores the
 * stored value; an empty field removes the target. Formulas work like in
 * every amount field ("=250*12").
 */
export function SavingsTargetField({ accountId, target }: { accountId: string; target: number | null }) {
  const stored = target === null ? "" : formatAmountInput(target);
  const [value, setValue] = useState(stored);
  const [, startTransition] = useTransition();

  function save() {
    const raw = value.trim();
    if (raw === stored) return;
    const fd = new FormData();
    fd.set("id", accountId);
    fd.set("target", raw);
    startTransition(() => setSavingsTarget(fd));
  }

  return (
    <label className="flex items-center justify-between gap-3 rounded-tile bg-sunken px-4 py-3">
      <span className="text-body font-bold">Ziel</span>
      <span className="relative">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder="3.000,00"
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
            "h-11 w-36 rounded-field border-[1.5px] border-accent bg-surface pr-7 pl-3 text-right text-body font-bold text-ink tabular-nums",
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
