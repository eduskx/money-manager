"use client";

import { useState } from "react";

import { formatEuro } from "@/lib/format";
import type { StillToGo, StillToGoGroupKey } from "@/lib/still-to-go";
import { TileTrigger } from "@/components/budget/TileTrigger";
import { IconChevronRight } from "@/components/icons";
import { cx, Sheet } from "@/components/ui";
import { useSectionLabels } from "@/components/SectionLabelsProvider";

const GROUP_TITLE: Record<Exclude<StillToGoGroupKey, "reserves">, string> = {
  dated: "Mit Termin",
  undated: "Ohne festen Termin",
  estimates: "Reserviert",
  spent: "Schon ausgegeben",
};

/**
 * "x € gehen noch raus" in the hero card (Edu's pick A, 2026-12-23): opens the
 * sheet that lists every charge behind the number, by due day. A `TileTrigger`,
 * so viewers can open it too.
 */
export function StillToGoButton({ toGo, until }: { toGo: StillToGo; until: string }) {
  const [open, setOpen] = useState(false);
  const total = formatEuro(toGo.total);
  const sections = useSectionLabels();

  return (
    <>
      <TileTrigger
        bare
        anchor="geht-noch-raus"
        label={`${total} gehen noch raus. Liste anzeigen`}
        onOpen={() => setOpen(true)}
        className={cx(
          "-mx-2 mt-3.5 flex min-h-12 items-center justify-between gap-3 rounded-tile bg-(--hero-button) px-4",
          "text-callout font-bold tabular-nums transition duration-(--motion-fast) ease-standard",
          "active:scale-[0.98] motion-reduce:active:scale-100",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-accent",
        )}
      >
        <span className="min-w-0">{total} gehen noch raus</span>
        <IconChevronRight className="h-5 w-5 shrink-0" />
      </TileTrigger>

      <Sheet open={open} onClose={() => setOpen(false)} title="Geht noch raus">
        <p className="mx-1 flex items-baseline justify-between gap-3">
          <span className="text-callout text-muted">{until}</span>
          <span className="text-headline font-extrabold tabular-nums">{total}</span>
        </p>
        {toGo.groups.map((group) => (
          <section key={group.key} className="mt-5">
            <h3 className="mx-1 flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <span className="text-micro font-bold tracking-[0.12em] text-muted uppercase">
                {group.key === "reserves" ? sections.RUECKLAGE.name : GROUP_TITLE[group.key]}
              </span>
              <span className="text-callout font-bold tabular-nums">{formatEuro(group.total)}</span>
            </h3>
            <ul className="mx-1">
              {group.items.map((item) => (
                <li
                  key={item.id}
                  className="flex min-h-14 items-center gap-3 border-line py-2 not-first:border-t"
                >
                  <span
                    aria-hidden
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-[18px]"
                  >
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold break-words">{item.label}</span>
                    <span
                      className={cx(
                        "block text-[13px] tabular-nums",
                        item.overdue ? "font-semibold text-warning" : "text-muted",
                      )}
                    >
                      {item.detail}
                    </span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">{formatEuro(item.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </Sheet>
    </>
  );
}
