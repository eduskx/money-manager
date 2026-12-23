"use client";

import { useState } from "react";

import { Chip, cx, focusRing } from "@/components/ui";

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const QUICK_DAYS: readonly number[] = [1, 15];

/** The day something is due: 1., 15., any other day or none. */
export function DayPicker({ value, onChange }: { value: number | null; onChange: (day: number | null) => void }) {
  const [other, setOther] = useState(value !== null && !QUICK_DAYS.includes(value));
  const choose = (day: number | null) => {
    setOther(false);
    onChange(day);
  };
  return (
    <>
      <div role="group" aria-label="Tag" className="mt-2 flex flex-wrap gap-2">
        {QUICK_DAYS.map((d) => (
          <Chip key={d} selected={!other && value === d} onClick={() => choose(d)} className="tabular-nums">
            {d}.
          </Chip>
        ))}
        <Chip selected={other} onClick={() => setOther(true)}>
          {other && value !== null ? `Am ${value}.` : "Anderer Tag"}
        </Chip>
        <Chip selected={!other && value === null} onClick={() => choose(null)}>
          Kein Termin
        </Chip>
      </div>
      {other && <DayGrid value={value} onChange={onChange} />}
    </>
  );
}

/** The days 1 to 31. */
export function DayGrid({
  value,
  disabled = false,
  onChange,
}: {
  value: number | null;
  disabled?: boolean;
  onChange: (day: number) => void;
}) {
  return (
    <div role="group" aria-label="Tag im Monat" className="mt-3 grid grid-cols-7 gap-1.5">
      {DAYS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={value === d}
          disabled={disabled}
          onClick={() => onChange(d)}
          className={cx(
            "h-11 rounded-field text-callout font-semibold tabular-nums transition-colors duration-(--motion-fast)",
            value === d ? "bg-accent text-on-accent" : "bg-sunken text-ink hover:bg-line",
            focusRing,
          )}
        >
          {d}
        </button>
      ))}
    </div>
  );
}
