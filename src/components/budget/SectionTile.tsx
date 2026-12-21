"use client";

import { useState } from "react";

import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import { formatEuro } from "@/lib/format";
import { BudgetColumn } from "@/components/BudgetColumn";
import { IconCoin, IconShield } from "@/components/icons";
import { ProgressRing, Sheet } from "@/components/ui";
import type { SavingsAccountOption } from "@/lib/tagesgeld";

import { CategoryBookings, type ColumnOption } from "./CategoryBookings";
import { TileTrigger } from "./TileTrigger";

const SECTIONS = {
  INCOME: { title: "Einnahmen", Icon: IconCoin, anchor: "einnahmen", emoji: "💶" },
  RUECKLAGE: { title: "Rücklagen", Icon: IconShield, anchor: "ruecklagen", emoji: "🐷" },
} as const;

const MONTH_NAME = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });

/**
 * The small line of a Monat tile: with bank data whether the income is there
 * and how much of the Rücklagen went out, else the number of entries.
 */
function rowDetail({
  section,
  plan,
  actual,
  missing,
  carry,
  count,
  tracked,
}: {
  section: keyof typeof SECTIONS;
  plan: number;
  actual?: number;
  missing: number;
  carry: number | null;
  count: number;
  tracked: boolean;
}): string {
  const withCarry = carry ? ` · inkl. ${formatEuro(carry)} Übertrag` : "";
  if (section === "INCOME") {
    if (!tracked || actual === undefined) return `${postenText(count)}${withCarry}`;
    return `${missing > 0 ? `${formatEuro(missing)} noch nicht da` : "alles da"}${withCarry}`;
  }
  if (!tracked || actual === undefined) return postenText(count);
  const percent = plan > 0 ? ` · ${Math.round((actual / plan) * 100)} %` : "";
  return `von ${formatEuro(plan)} überwiesen${percent}`;
}

function postenText(count: number) {
  return count === 1 ? "1 Eintrag" : `${count} Einträge`;
}

/**
 * Einnahmen or Rücklagen as a tile next to each other (Budget variant B):
 * plan amount, the actual amount of a real month, and the number of entries.
 * A tap opens a sheet with the entries, edited inline as in the column sheets.
 *
 * `actual` is undefined in the template (no transactions there). For
 * Einnahmen it is the income that counts (planned income before it arrives,
 * `countedIncome`); `received` is what really came in, `missing` the rest.
 * `carry` (Einnahmen only) is the computed carry-over row: shown in the sheet,
 * not editable.
 */
export function SectionTile({
  section,
  monthId,
  entries,
  plan,
  actual,
  received,
  missing = 0,
  share,
  carry = null,
  carryLabel = "Vormonat",
  tracking = null,
  savingsAccounts = null,
  columns = [],
  variant = "tile",
}: {
  section: keyof typeof SECTIONS;
  monthId: string;
  entries: EntryView[];
  plan: number;
  actual?: number;
  /** Einnahmen: what really came in (carry included). */
  received?: number;
  /** Einnahmen: planned income not there yet. */
  missing?: number;
  /** Share of the income in percent (Rücklagen). */
  share?: number;
  carry?: number | null;
  carryLabel?: string;
  tracking?: EntryTracking;
  /** Rücklagen: the savings accounts a reserve can go to. */
  savingsAccounts?: SavingsAccountOption[] | null;
  /** The month's categories: a booking can move to one. */
  columns?: ColumnOption[];
  /** "card": a big tile in the Monat tab, like the category tiles (P3). */
  variant?: "tile" | "card";
}) {
  const [open, setOpen] = useState(false);
  const { title, Icon, anchor, emoji } = SECTIONS[section];
  const count = entries.length + (carry !== null ? 1 : 0);
  const istText =
    received !== undefined
      ? `eingegangen ${formatEuro(received)}`
      : actual !== undefined
        ? `Ist ${formatEuro(actual)}`
        : null;
  // One main number (simplify S1): what counts in a real month, the plan in
  // the template. The other number only small underneath; missing income
  // stays visible in the words of the entry status.
  const sub =
    missing > 0
      ? `${formatEuro(missing)} noch nicht da`
      : actual !== undefined
        ? `von ${formatEuro(plan)}`
        : share !== undefined
          ? `${Math.round(share)} % der Einnahmen`
          : postenText(count);

  const tracked = !!tracking?.active;
  const bookingsShown = actual !== undefined && tracked;
  const manual = (
    <div className="mt-5">
      {carry !== null && (
        <div className="flex min-w-0 items-center gap-1">
          <span
            title={carryLabel}
            className="min-w-0 flex-1 truncate px-2 py-2 text-sm text-faint"
          >
            {carryLabel}
          </span>
          <span className="w-20 shrink-0 px-2 py-2 text-right text-sm text-faint tabular-nums">
            {formatEuro(carry)}
          </span>
          <span className="h-9 w-9 shrink-0" aria-hidden />
        </div>
      )}
      <BudgetColumn
        section={section}
        entries={entries}
        monthId={monthId}
        tracking={tracking}
        savingsAccounts={savingsAccounts}
        split={bookingsShown}
      />
    </div>
  );

  const label = `${title}: Plan ${formatEuro(plan)}${istText ? `, ${istText}` : ""}${missing > 0 ? `, ${sub}` : ""}, ${postenText(count)}. Einträge anzeigen`;
  const trigger =
    variant === "card" ? (
      <TileTrigger anchor={anchor} label={label} onOpen={() => setOpen(true)} className="min-h-40">
        {/* Same build as a category tile (P3, Edu's pick A): Rücklagen fill a
            ring once bank data says how much went out, Einnahmen keep a disc. */}
        {section === "RUECKLAGE" && tracked && plan > 0 ? (
          <span className="w-[60px]">
            <ProgressRing
              value={Math.min(actual ?? 0, plan)}
              max={plan}
              label={`${formatEuro(actual ?? 0)} von ${formatEuro(plan)} überwiesen`}
              size={60}
              thickness={7}
              track="sunken"
            >
              <span aria-hidden className="text-[24px] leading-none">
                {emoji}
              </span>
            </ProgressRing>
          </span>
        ) : (
          <span
            aria-hidden
            className="grid h-[60px] w-[60px] place-items-center rounded-full bg-sunken text-[26px]"
          >
            {emoji}
          </span>
        )}
        <span className="mt-3.5 text-[15px] font-bold leading-snug">{title}</span>
        <span className="mt-0.5 text-[19px] font-extrabold tabular-nums">
          {formatEuro(section === "INCOME" ? (actual ?? plan) : tracked ? (actual ?? 0) : plan)}
        </span>
        <span className="text-[13px] text-muted tabular-nums">
          {rowDetail({ section, plan, actual, missing, carry, count, tracked })}
        </span>
      </TileTrigger>
    ) : (
      <TileTrigger anchor={anchor} label={label} onOpen={() => setOpen(true)}>
        <Icon className="h-6 w-6 text-accent" />
        <span className="mt-3 text-[13px] text-muted">{title}</span>
        <span className="text-[17px] font-bold tabular-nums">
          {formatEuro(actual ?? plan)}
        </span>
        <span className="text-[13px] text-muted tabular-nums">{sub}</span>
      </TileTrigger>
    );

  return (
    <>
      {trigger}

      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <p className="mx-1 text-[13px] text-muted tabular-nums">
          Plan {formatEuro(plan)}
          {istText && ` · ${istText}`}
        </p>
        {/* Bookings first, typed entries under "Von Hand" (S2, Edu's pick
            2026-12-21). A real month lists what came in / went to
            Rücklagen (Granola 2026-12-20). */}
        {bookingsShown && tracking ? (
          <CategoryBookings
            monthId={monthId}
            target={{ kind: "section", section }}
            active={open}
            icon={emoji}
            columns={columns}
            monthName={MONTH_NAME.format(new Date(Date.UTC(tracking.month.year, tracking.month.month - 1, 1)))}
          >
            {manual}
          </CategoryBookings>
        ) : (
          manual
        )}
      </Sheet>
    </>
  );
}
