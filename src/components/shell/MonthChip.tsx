"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { MonthPicker, MonthPickerLegend } from "@/components/MonthPicker";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";
import { usePendingNavigation } from "@/components/usePendingNavigation";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

const MONTH_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

/**
 * The month bar in the header: on phones a full-width row under the
 * household name ("Dezember 2026", P3, Edu's pick A), from lg a chip
 * ("Dez. 2026"). A tap on the month opens the
 * "Monat wählen" sheet: a year stepper and the month grid. Arrows on both
 * sides step one month back or ahead (review 2026-12-21: the fast way for the
 * neighbouring month, the sheet for jumps). The choice goes into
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
  year: loadedYear,
  month: loadedMonth,
  today,
  maxYear,
  maxMonth,
  generatedKeys,
  keepQuery,
}: {
  year: number;
  month: number;
  /** Today's month on the server, target of the "Aktueller Monat" chip. */
  today: { year: number; month: number };
  maxYear: number;
  maxMonth: number;
  generatedKeys: string[];
  /** Other params of the page to keep when the month changes (`zeit=12m`). */
  keepQuery?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // The tapped month shows at once; stepping on works before it has loaded.
  const { shown, go: navigate, pendingProps } = usePendingNavigation({ year: loadedYear, month: loadedMonth });
  const { year, month } = shown;
  const [open, setOpen] = useState(false);
  // Remounts the picker on every opening, so it starts at the shown year.
  const [openCount, setOpenCount] = useState(0);

  const isBeyondMax = (y: number, m: number) => y > maxYear || (y === maxYear && m > maxMonth);

  function go(y: number, m: number) {
    if (isBeyondMax(y, m)) return;
    setOpen(false);
    navigate({ year: y, month: m }, () =>
      router.push(`${pathname}?y=${y}&m=${m}${keepQuery ? `&${keepQuery}` : ""}`),
    );
  }

  function openSheet() {
    setOpenCount((n) => n + 1);
    setOpen(true);
  }

  const current = monthLong.format(new Date(year, month - 1));
  const isToday = year === today.year && month === today.month;
  const prev = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  const hasNext = !isBeyondMax(next.y, next.m);

  return (
    <>
      <div {...pendingProps} className="flex w-full items-center justify-between rounded-full bg-surface lg:w-auto">
        <StepButton label="Vorheriger Monat" onClick={() => go(prev.y, prev.m)}>
          <IconChevronLeft className="h-5 w-5" />
        </StepButton>
        <button
          type="button"
          onClick={openSheet}
          aria-haspopup="dialog"
          aria-label={`Monat: ${current}. Monat wählen`}
          className={cx(
            "min-h-11 min-w-0 flex-1 rounded-full px-3 text-callout font-semibold tabular-nums text-ink",
            "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
            focusRing,
          )}
        >
          <span className="lg:hidden">{current}</span>
          <span className="hidden lg:inline">{MONTH_SHORT[month - 1]}. {year}</span>
        </button>
        <StepButton label="Nächster Monat" onClick={() => go(next.y, next.m)} disabled={!hasNext}>
          <IconChevronRight className="h-5 w-5" />
        </StepButton>
      </div>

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

function StepButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cx(
        "grid h-11 w-11 place-items-center rounded-full text-muted",
        "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken hover:text-ink",
        "disabled:pointer-events-none disabled:opacity-30",
        focusRing,
      )}
    >
      {children}
    </button>
  );
}
