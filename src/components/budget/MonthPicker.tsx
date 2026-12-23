"use client";

import type { YearMonth } from "@/lib/installments";
import { LONG_MONTHS, SHORT_MONTHS } from "@/lib/recurrence";
import { cx, focusRing } from "@/components/ui";

const yearButton = cx(
  "grid h-11 w-11 place-items-center rounded-field text-section font-bold text-muted hover:bg-sunken",
  focusRing,
);

/** A month of any year: the year with ‹ ›, below it the twelve months. */
export function MonthPicker({
  label,
  value,
  onChange,
}: {
  /** Accessible name of the month grid. */
  label: string;
  value: YearMonth;
  onChange: (next: YearMonth) => void;
}) {
  return (
    <>
      <div className="mt-1 flex items-center justify-center gap-2">
        <button
          type="button"
          aria-label="Jahr zurück"
          onClick={() => onChange({ ...value, year: value.year - 1 })}
          className={yearButton}
        >
          ‹
        </button>
        <span aria-live="polite" className="min-w-14 text-center text-callout font-semibold tabular-nums">
          {value.year}
        </span>
        <button
          type="button"
          aria-label="Jahr vor"
          onClick={() => onChange({ ...value, year: value.year + 1 })}
          className={yearButton}
        >
          ›
        </button>
      </div>
      <div role="group" aria-label={label} className="mt-2 grid grid-cols-6 gap-1.5">
        {SHORT_MONTHS.map((name, i) => {
          const on = value.month === i + 1;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              aria-label={`${LONG_MONTHS[i]} ${value.year}`}
              onClick={() => onChange({ ...value, month: i + 1 })}
              className={cx(
                "h-11 rounded-field text-callout font-semibold transition-colors duration-(--motion-fast)",
                on ? "bg-accent text-on-accent" : "bg-sunken text-ink hover:bg-line",
                focusRing,
              )}
            >
              {name}
            </button>
          );
        })}
      </div>
    </>
  );
}
