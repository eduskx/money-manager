"use client";

import { useState } from "react";

import { IconChevronLeft, IconChevronRight } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

const MONTH_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

const iconButton = cx(
  "grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink",
  "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
  "disabled:pointer-events-none disabled:opacity-40",
  focusRing,
);

/**
 * Year stepper + month grid, shared by the month chip ("Monat wählen") and
 * the start point sheet (S7). The caller decides which months can be picked
 * and which are tinted; the picker only keeps the shown year.
 *
 * Order of states: selected beats everything, then locked, then tinted,
 * then the neutral rest.
 */
export function MonthPicker({
  selected,
  selectedEnd = null,
  initialYear,
  minYear,
  maxYear,
  isLocked,
  isTinted,
  tintLabel,
  onPick,
}: {
  selected: { year: number; month: number } | null;
  /** The other end of a range; the months between are tinted by the caller. */
  selectedEnd?: { year: number; month: number } | null;
  initialYear: number;
  /** Earliest year the stepper reaches; leave out for no limit. */
  minYear?: number;
  maxYear: number;
  isLocked: (year: number, month: number) => boolean;
  isTinted: (year: number, month: number) => boolean;
  /** Read after a tinted month's name, e.g. "angelegt". */
  tintLabel: string;
  onPick: (year: number, month: number) => void;
}) {
  const [year, setYear] = useState(initialYear);

  return (
    <div>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setYear((y) => y - 1)}
          disabled={minYear !== undefined && year <= minYear}
          aria-label="Jahr zurück"
          className={iconButton}
        >
          <IconChevronLeft className="h-5 w-5" />
        </button>
        <span className="text-section tabular-nums" aria-live="polite">
          {year}
        </span>
        <button
          type="button"
          onClick={() => setYear((y) => y + 1)}
          disabled={year >= maxYear}
          aria-label="Jahr vor"
          className={iconButton}
        >
          <IconChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-2">
        {MONTH_SHORT.map((name, i) => {
          const m = i + 1;
          const isSelected = [selected, selectedEnd].some((s) => s?.year === year && s.month === m);
          const locked = isLocked(year, m);
          const tinted = isTinted(year, m);
          return (
            <button
              key={m}
              type="button"
              onClick={() => onPick(year, m)}
              disabled={locked}
              aria-current={isSelected ? "date" : undefined}
              aria-label={`${monthLong.format(new Date(year, i))}${tinted ? `, ${tintLabel}` : ""}`}
              className={cx(
                "min-h-12 rounded-tile text-callout font-semibold",
                "transition-colors duration-(--motion-fast) ease-standard",
                focusRing,
                isSelected
                  ? "bg-accent text-on-accent"
                  : locked
                    ? "text-faint opacity-50"
                    : tinted
                      ? "bg-accent/15 text-accent hover:bg-accent/25"
                      : "bg-sunken text-ink hover:bg-line",
              )}
            >
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The legend dot under a picker: "Getönt = …". */
export function MonthPickerLegend({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-caption text-muted">
      <span aria-hidden className="h-3 w-3 shrink-0 rounded-full bg-accent/15 ring-1 ring-accent/40" />
      {children}
    </p>
  );
}
