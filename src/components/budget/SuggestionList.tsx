"use client";

import { useState, useTransition } from "react";

import type { ColumnSuggestion } from "@/lib/column-suggestions";
import { formatEuro } from "@/lib/format";
import { FAILED } from "@/lib/messages";
import { acceptColumnSuggestions } from "@/lib/plan-from-booking-actions";
import { IconCheck } from "@/components/icons";
import { Button, cx, focusRing } from "@/components/ui";

import { GroupHeading } from "./GroupHeading";

/**
 * Steady charges of a category that the plan does not know yet, all ticked:
 * one tap turns them into entries that repeat (T4, Edu's pick A, 2026-12-22).
 */
export function SuggestionList({ monthId, suggestions }: { monthId: string; suggestions: ColumnSuggestion[] }) {
  // Remembers what was unticked, so a suggestion that shows up later is ticked.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const chosen = suggestions.filter((s) => !skipped.has(s.transactionId));

  function toggle(id: string) {
    setSkipped((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function accept() {
    setError(null);
    startTransition(async () => {
      const result = await acceptColumnSuggestions({ monthId, transactionIds: chosen.map((s) => s.transactionId) });
      if (!result) setError(FAILED);
      else if (result.refused.length > 0) {
        setError(`Gibt es hier schon mit diesem Namen: ${result.refused.join(", ")}.`);
      }
    });
  }

  return (
    <section className="mt-6" aria-label="Vorschläge aus deinen Umsätzen">
      <GroupHeading
        label={suggestions.every((s) => s.repeatMonths === 1) ? "Kommt jeden Monat" : "Kommt regelmäßig"}
        count={suggestions.length}
      />
      <p className="mx-1 mb-2 text-callout text-muted">In deinen Umsätzen gefunden, fehlt noch im Plan.</p>
      <ul className="space-y-1">
        {suggestions.map((s) => {
          const on = !skipped.has(s.transactionId);
          return (
            <li key={s.transactionId}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(s.transactionId)}
                className={cx(
                  "flex min-h-14 w-full min-w-0 items-center gap-3 rounded-tile px-2 py-2.5 text-left transition-colors duration-(--motion-fast)",
                  on ? "bg-accent/12" : "hover:bg-sunken",
                  focusRing,
                )}
              >
                <span
                  aria-hidden
                  className={cx(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-full",
                    on ? "bg-accent text-on-accent" : "border-2 border-faint",
                  )}
                >
                  {on && <IconCheck className="h-3.5 w-3.5 [stroke-width:3]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{s.name}</span>
                  <span className="block truncate text-caption text-muted">
                    {s.repeatMonths === 1 ? `um den ${s.dueDay}.` : "einmal im Jahr"} · {s.bookings} Zahlungen
                  </span>
                </span>
                <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(s.cents / 100)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mx-1 mt-3 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <Button block className="mt-3" onClick={accept} disabled={busy || chosen.length === 0}>
        {chosen.length === 0 ? "Eintragen" : `${chosen.length} eintragen`}
      </Button>
    </section>
  );
}
