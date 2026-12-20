"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { MonthPicker, MonthPickerLegend } from "@/components/MonthPicker";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

const MONTH_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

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
  // Remounts the picker on every opening, so it starts at the shown year.
  const [openCount, setOpenCount] = useState(0);

  const isBeyondMax = (y: number, m: number) => y > maxYear || (y === maxYear && m > maxMonth);

  function go(y: number, m: number) {
    if (isBeyondMax(y, m)) return;
    setOpen(false);
    router.push(`${pathname}?y=${y}&m=${m}`);
  }

  function openSheet() {
    setOpenCount((n) => n + 1);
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
        <MonthPicker
          key={openCount}
          selected={{ year, month }}
          initialYear={year}
          maxYear={maxYear}
          isLocked={isBeyondMax}
          isTinted={(y, m) => generatedKeys.includes(`${y}-${m}`)}
          tintLabel="angelegt"
          onPick={go}
        />
        <div className="mt-3 flex min-h-11 items-center justify-between gap-3">
          <MonthPickerLegend>Getönt = schon angelegt</MonthPickerLegend>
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
