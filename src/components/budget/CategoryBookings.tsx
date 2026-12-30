"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";

import {
  bookingHeading,
  bookingSubline,
  type CategoryTransaction,
} from "@/lib/category-bookings";
import { neighbourName, type BookingTarget } from "@/lib/booking-picker";
import { clearColumnEntries, loadTargetTransactions } from "@/lib/category-transaction-actions";
import { formatEuro } from "@/lib/format";
import { IconPlus } from "@/components/icons";
import { useAssign } from "@/components/transactions/useAssign";
import { useSectionLabels } from "@/components/SectionLabelsProvider";
import { askConfirm, Button, Skeleton } from "@/components/ui";
import { cx, focusRing } from "@/components/ui";
import type { YearMonth } from "@/lib/entry-match";

import { AddSheet } from "./AddSheet";

export type ColumnOption = { id: string; name: string; emoji: string | null };

/**
 * The bookings of a budget sheet in a real month: a category (L3, since
 * Granola 2026-12-20 every category, not only Richtwerte), Einnahmen or
 * Rücklagen. A tap opens the booking's detail sheet (T1, the same everywhere). One button "Neu" at the end
 * (T3) adds to the list: a booking, or a typed entry.
 *
 * Loads when the sheet opens (`active`), not with the page.
 */
export function CategoryBookings({
  monthId,
  target,
  active,
  icon,
  columns,
  entryCount = 0,
  month,
  typedEntries = true,
  quietAdd = false,
  children,
}: {
  monthId: string;
  target: BookingTarget;
  active: boolean;
  /** Shown on every row: the category's emoji, or the section's sign. */
  icon: string;
  /** The month's categories (names the target). */
  columns: ColumnOption[];
  /** Richtwert only: typed entries that now count twice (banner). */
  entryCount?: number;
  month: YearMonth;
  /** False under "Richtwert": typed entries don't count there, so "Neu" only offers bookings. */
  typedEntries?: boolean;
  /** "Neu" steps back while something above it asks for the main tap. */
  quietAdd?: boolean;
  /** What sits between the bookings and "Neu": the typed entries. */
  children?: ReactNode;
}) {
  const [items, setItems] = useState<CategoryTransaction[] | null>(null);
  const [adding, setAdding] = useState(false);
  const monthName = neighbourName(month.year, month.month, 0);
  const [clearing, startClearing] = useTransition();
  const sections = useSectionLabels();
  const targetKey = target.kind === "column" ? target.columnId : target.section;
  const hereName =
    target.kind === "column" ? (columns.find((c) => c.id === target.columnId)?.name ?? "") : sections[target.section].name;

  const reload = useCallback(async () => {
    setItems((await loadTargetTransactions(monthId, target)) ?? []);
    // `target` is identified by targetKey; the object is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthId, targetKey]);

  const { openSheet, ui } = useAssign(reload);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    loadTargetTransactions(monthId, target).then((rows) => {
      if (!stale) setItems(rows ?? []);
    });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, monthId, targetKey]);

  async function clearEntries() {
    if (target.kind !== "column") return;
    const word = entryCount === 1 ? "Eintrag" : "Einträge";
    const yes = await askConfirm({
      title: `${entryCount} ${word} aus dieser Kategorie löschen?`,
      text: "Deine Umsätze bleiben.",
      action: "Löschen",
    });
    if (!yes) return;
    startClearing(async () => {
      await clearColumnEntries(target.columnId);
    });
  }

  return (
    <>
    <section className="mx-1 mt-6" aria-label={`Umsätze im ${monthName}`}>
      {entryCount > 0 && (
        <div className="mb-5 flex items-center gap-3 rounded-tile bg-sunken p-4">
          <p className="min-w-0 flex-1 text-callout">
            <span className="block font-bold">
              {entryCount} {entryCount === 1 ? "Eintrag" : "Einträge"} brauchst du nicht mehr
            </span>
            <span className="text-muted">Hier zählen jetzt deine Umsätze.</span>
          </p>
          <Button variant="outline" size="sm" onClick={clearEntries} disabled={clearing}>
            Entfernen
          </Button>
        </div>
      )}

      <h3 className="flex items-baseline justify-between text-micro font-bold tracking-[0.12em] text-muted uppercase">
        <span>Umsätze im {monthName}</span>
        {items && items.length > 0 && <span className="tabular-nums">{items.length}</span>}
      </h3>

      {items === null ? (
        <div className="mt-2 space-y-2" aria-hidden>
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : items.length === 0 ? (
        <p className="mt-2 text-callout text-muted">Noch keine Umsätze hier.</p>
      ) : (
        <ul className="mt-1 divide-y divide-line">
          {items.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() =>
                  openSheet({
                    id: t.id,
                    title: bookingHeading(t),
                    // The list counts money out as positive, the sheet shows it signed.
                    amount: target.kind === "section" && target.section === "INCOME" ? t.amount : -t.amount,
                    currency: "EUR",
                    date: t.date,
                    assigned: true,
                  })
                }
                className={cx(
                  "flex min-h-16 w-full min-w-0 items-center gap-3 rounded-field py-2 text-left",
                  focusRing,
                )}
              >
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-lg">
                  {icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-body font-semibold">{bookingHeading(t)}</span>
                    {t.customTitle && (
                      <span className="shrink-0 rounded-full bg-accent/12 px-2 py-0.5 text-micro font-semibold text-accent">
                        eigener Titel
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-caption text-muted">
                    <span className="truncate">{bookingSubline(t)}</span>
                    {t.entryLabel && (
                      <span
                        title={`Bezahlt den Eintrag ${t.entryLabel}`}
                        className="min-w-0 truncate rounded-full bg-accent/12 px-2 py-px font-semibold text-accent"
                      >
                        {t.entryLabel}
                      </span>
                    )}
                  </span>
                </span>
                <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(t.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>

      {children}

      <div className="mx-1 mt-5">
        <Button block variant={quietAdd ? "outline" : "primary"} onClick={() => setAdding(true)}>
          <IconPlus className="h-4 w-4" />
          Neu
        </Button>
      </div>

      {ui}

      {adding && (
        <AddSheet
          monthId={monthId}
          month={month}
          target={target}
          hereName={hereName}
          typedEntries={typedEntries}
          onClose={() => setAdding(false)}
          onAdded={reload}
        />
      )}
    </>
  );
}
