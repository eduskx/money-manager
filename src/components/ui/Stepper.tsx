"use client";

import { cx } from "./cx";
import { focusRing } from "./Button";

/** A whole number with − and + (44 px each), for small counts without a keyboard. */
export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  /** Visible label above ("Wie viele Raten insgesamt?"). */
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const button = cx(
    "grid h-11 w-11 place-items-center rounded-field bg-surface text-headline font-bold text-ink disabled:opacity-40",
    focusRing,
  );
  return (
    <div role="group" aria-label={label}>
      <p aria-hidden className="mx-1 text-callout font-semibold text-muted">
        {label}
      </p>
      <div className="mt-2 flex items-center justify-between rounded-tile bg-sunken p-1.5">
        <button
          type="button"
          aria-label="Eins weniger"
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          className={button}
        >
          −
        </button>
        <output aria-live="polite" className="text-headline font-extrabold tabular-nums">
          {value}
        </output>
        <button
          type="button"
          aria-label="Eins mehr"
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          className={button}
        >
          +
        </button>
      </div>
    </div>
  );
}
