"use client";

import Link from "next/link";
import { useState } from "react";

import type { HistoryRange } from "@/lib/analytics";
import { IconCheck, IconChevronDown } from "@/components/icons";
import { cx, focusRing, Sheet } from "@/components/ui";

/**
 * "6 Monate ▾" in the Verlauf card (P5, Edu's pick: variant A with C's
 * filter): opens a sheet with the ranges. Each option is a link, so the
 * range lives in the URL (?monate=) like the month and the view.
 */
export function RangePicker({ value, hrefs }: { value: HistoryRange; hrefs: Record<HistoryRange, string> }) {
  const [open, setOpen] = useState(false);
  const ranges = Object.keys(hrefs).map(Number) as HistoryRange[];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cx(
          "-my-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-accent/15 px-3.5 text-callout font-bold text-accent",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-accent/25",
          focusRing,
        )}
      >
        <span className="sr-only">Zeitraum: </span>
        {value} Monate
        <IconChevronDown className="h-4 w-4" />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Zeitraum">
        <ul className="pb-2">
          {ranges.map((r, i) => {
            const active = r === value;
            return (
              <li key={r} className={cx(i > 0 && "border-t border-line")}>
                <Link
                  href={hrefs[r]}
                  replace
                  scroll={false}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "true" : undefined}
                  className={cx(
                    "-mx-2 flex min-h-14 items-center justify-between gap-3 rounded-tile px-2 text-body",
                    active ? "font-bold text-ink" : "font-semibold text-ink",
                    focusRing,
                  )}
                >
                  Letzte {r} Monate
                  {active && <IconCheck className="h-5 w-5 text-accent" />}
                </Link>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
