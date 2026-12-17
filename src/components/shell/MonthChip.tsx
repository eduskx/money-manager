"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { IconChevronLeft, IconChevronRight } from "@/components/icons";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

const MONTH_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

const iconButton = cx(
  "grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink",
  "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
  "disabled:pointer-events-none disabled:opacity-40",
  focusRing,
);

/**
 * The month chip in the header ("Dez. 2026", prototype C). A tap opens the
 * "Monat wählen" sheet: a year stepper and the month grid. No arrows for the
 * neighbouring months, the grid already does that job. The choice goes into
 * the URL (?y=&m=) of the current page, so Start and Budget keep the month.
 *
 * "Aktueller Monat" jumps back to today; it only shows while another month
 * is selected (Edu, 2026-12-17, variant D2: chip beside the legend, in
 * thumb reach and without extra height).
 *
 * maxYear/maxMonth: the latest selectable month (see maxSelectableMonth: the
 * current year, in December also the next one). generatedKeys: months that
 * already exist, tinted in the grid. Format "2026-7" like monthKey() in
 * lib/month.ts, which cannot be imported here because it loads Prisma.
 */
export function MonthChip({
  year,
  month,
  today,
  maxYear,
  maxMonth,
  generatedKeys,
}: {
  year: number;
  month: number;
  /** Today's month on the server, target of the "Aktueller Monat" chip. */
  today: { year: number; month: number };
  maxYear: number;
  maxMonth: number;
  generatedKeys: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(year);

  const isBeyondMax = (y: number, m: number) => y > maxYear || (y === maxYear && m > maxMonth);

  function go(y: number, m: number) {
    if (isBeyondMax(y, m)) return;
    setOpen(false);
    router.push(`${pathname}?y=${y}&m=${m}`);
  }

  function openSheet() {
    setPickerYear(year);
    setOpen(true);
  }

  const current = monthLong.format(new Date(year, month - 1));
  const isToday = year === today.year && month === today.month;

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-haspopup="dialog"
        aria-label={`Monat: ${current}. Monat wählen`}
        className={cx(
          "min-h-11 shrink-0 rounded-full bg-surface px-4 text-callout font-semibold tabular-nums text-ink",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
          focusRing,
        )}
      >
        {MONTH_SHORT[month - 1]}. {year}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Monat wählen">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPickerYear((y) => y - 1)}
            aria-label="Jahr zurück"
            className={iconButton}
          >
            <IconChevronLeft className="h-5 w-5" />
          </button>
          <span className="text-section tabular-nums" aria-live="polite">
            {pickerYear}
          </span>
          <button
            type="button"
            onClick={() => setPickerYear((y) => y + 1)}
            disabled={pickerYear >= maxYear}
            aria-label="Jahr vor"
            className={iconButton}
          >
            <IconChevronRight className="h-5 w-5" />
          </button>
        </div>

        {/* Order of states: selected beats everything, then locked, then
            "already created" (tinted), then the neutral rest. */}
        <div className="mt-2 grid grid-cols-4 gap-2">
          {MONTH_SHORT.map((name, i) => {
            const m = i + 1;
            const selected = pickerYear === year && m === month;
            const locked = isBeyondMax(pickerYear, m);
            const generated = generatedKeys.includes(`${pickerYear}-${m}`);
            return (
              <button
                key={m}
                type="button"
                onClick={() => go(pickerYear, m)}
                disabled={locked}
                aria-current={selected ? "date" : undefined}
                aria-label={`${monthLong.format(new Date(pickerYear, i))}${generated ? ", angelegt" : ""}`}
                className={cx(
                  "min-h-12 rounded-tile text-callout font-semibold",
                  "transition-colors duration-(--motion-fast) ease-standard",
                  focusRing,
                  selected
                    ? "bg-accent text-on-accent"
                    : locked
                      ? "text-faint opacity-50"
                      : generated
                        ? "bg-accent/15 text-accent hover:bg-accent/25"
                        : "bg-sunken text-ink hover:bg-line",
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex min-h-11 items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-caption text-muted">
            <span aria-hidden className="h-3 w-3 rounded-full bg-accent/15 ring-1 ring-accent/40" />
            Getönt = schon angelegt
          </p>
          {!isToday && (
            <Button variant="outline" size="sm" onClick={() => go(today.year, today.month)}>
              Aktueller Monat
            </Button>
          )}
        </div>
      </Sheet>
    </>
  );
}
