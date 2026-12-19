"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import {
  bookingDay,
  bookingHeading,
  bookingSubline,
  cleanCustomTitle,
  MAX_CUSTOM_TITLE,
  type CategoryTransaction,
} from "@/lib/category-bookings";
import {
  clearColumnEntries,
  loadColumnTransactions,
  renameTransaction,
} from "@/lib/category-transaction-actions";
import { assignTransaction } from "@/lib/transaction-actions";
import { formatEuro } from "@/lib/format";
import { Button, Chip, Sheet, Skeleton, Switch, TextField } from "@/components/ui";
import { cx, focusRing } from "@/components/ui";

export type ColumnOption = { id: string; name: string; emoji: string | null };

/**
 * The bookings of a Richtwert category (L3, Edu's pick C, 2026-12-19): what
 * really went out this month, newest first. Typed entries next to them would
 * count twice in the head, so a banner offers to remove them. A tap opens a
 * booking: own title, category, "‹Händler› immer hierhin".
 *
 * Loads when the category sheet opens (`active`), not with the Budget page.
 */
export function CategoryBookings({
  columnId,
  active,
  icon,
  columns,
  entryCount,
  monthName,
}: {
  columnId: string;
  active: boolean;
  /** The category's emoji (or its fallback), shown on every row. */
  icon: string;
  /** The month's categories, for moving a booking. */
  columns: ColumnOption[];
  /** Typed entries of this category in this month. */
  entryCount: number;
  /** "Dezember". */
  monthName: string;
}) {
  const [items, setItems] = useState<CategoryTransaction[] | null>(null);
  const [selected, setSelected] = useState<CategoryTransaction | null>(null);
  const [clearing, startClearing] = useTransition();

  const reload = useCallback(async () => {
    setItems((await loadColumnTransactions(columnId)) ?? []);
  }, [columnId]);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    loadColumnTransactions(columnId).then((rows) => {
      if (!stale) setItems(rows ?? []);
    });
    return () => {
      stale = true;
    };
  }, [active, columnId]);

  function clearEntries() {
    const word = entryCount === 1 ? "Eintrag" : "Einträge";
    if (!window.confirm(`${entryCount} getippte ${word} dieser Kategorie löschen? Die Umsätze bleiben.`)) return;
    startClearing(async () => {
      await clearColumnEntries(columnId);
    });
  }

  return (
    <section className="mx-1 mt-5" aria-label={`Umsätze im ${monthName}`}>
      {entryCount > 0 && (
        <div className="mb-5 flex items-center gap-3 rounded-tile bg-sunken p-4">
          <p className="min-w-0 flex-1 text-callout">
            <span className="block font-bold">
              {entryCount} getippte {entryCount === 1 ? "Eintrag doppelt" : "Einträge doppeln"} diese Umsätze
            </span>
            <span className="text-muted">Sie zählen nicht mehr mit, die Umsätze reichen.</span>
          </p>
          <Button variant="outline" size="sm" onClick={clearEntries} disabled={clearing}>
            Entfernen
          </Button>
        </div>
      )}

      <h3 className="flex items-baseline justify-between text-caption font-bold uppercase tracking-wider text-muted">
        <span>Umsätze im {monthName}</span>
        {items && items.length > 0 && <span className="tabular-nums">{items.length}</span>}
      </h3>

      {items === null ? (
        <div className="mt-2 space-y-2" aria-hidden>
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : items.length === 0 ? (
        <p className="mt-2 text-callout text-muted">Noch keine Umsätze in dieser Kategorie.</p>
      ) : (
        <ul className="mt-1 divide-y divide-line">
          {items.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setSelected(t)}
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
                  <span className="block truncate text-caption text-muted">{bookingSubline(t)}</span>
                </span>
                <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(t.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <BookingSheet
          key={selected.id}
          booking={selected}
          icon={icon}
          columnId={columnId}
          columns={columns}
          onClose={() => setSelected(null)}
          onChanged={reload}
        />
      )}
    </section>
  );
}

function BookingSheet({
  booking,
  icon,
  columnId,
  columns,
  onClose,
  onChanged,
}: {
  booking: CategoryTransaction;
  icon: string;
  columnId: string;
  columns: ColumnOption[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [title, setTitle] = useState(booking.customTitle ?? "");
  const [saved, setSaved] = useState(booking.customTitle ?? "");
  const [target, setTarget] = useState(columnId);
  const [always, setAlways] = useState(booking.ruleHere);
  const [, startTransition] = useTransition();
  const valid = cleanCustomTitle(title) !== undefined;
  const targetName = columns.find((c) => c.id === target)?.name ?? "";

  // Saves the title once, on blur, Enter and when the sheet closes (a
  // closing sheet takes the focus away without a blur we could rely on).
  function saveTitle() {
    if (!valid || title.trim() === saved.trim()) return;
    setSaved(title);
    startTransition(async () => {
      if (await renameTransaction(booking.id, title)) await onChanged();
    });
  }

  function move(next: string, learn: boolean) {
    startTransition(async () => {
      const res = await assignTransaction({
        transactionId: booking.id,
        choice: { kind: "column", columnId: next },
        learn,
      });
      if (res.ok) await onChanged();
    });
  }

  function chooseColumn(next: string) {
    if (next === target) return;
    setTarget(next);
    move(next, always);
  }

  function chooseAlways(next: boolean) {
    setAlways(next);
    // Switching on teaches the rule now; off only stops the next move from
    // learning (the existing rule stays, it can be changed under Regeln).
    if (next) move(target, true);
  }

  function close() {
    saveTitle();
    onClose();
  }

  return (
    <Sheet open onClose={close} title={booking.merchant} hideTitle>
      <div className="mx-1 flex min-w-0 items-start gap-3">
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-xl">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-headline font-extrabold break-words">{booking.merchant}</p>
          <p className="text-caption text-muted break-words">
            {bookingDay(booking.date)}
            {booking.bankText ? ` · ${booking.bankText}` : ""}
          </p>
        </div>
        <p className="shrink-0 text-headline font-extrabold tabular-nums">{formatEuro(booking.amount)}</p>
      </div>

      <TextField
        label="Eigener Titel"
        className="mx-1 mt-5"
        value={title}
        maxLength={MAX_CUSTOM_TITLE}
        placeholder={booking.merchant}
        enterKeyHint="done"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={saveTitle}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            saveTitle();
            e.currentTarget.blur();
          }
        }}
        hint="Nur für diesen Umsatz. Leer lassen zeigt den Händler."
      />

      <fieldset className="mx-1 mt-5">
        <legend className="text-caption font-semibold text-muted">Kategorie</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {columns.map((c) => (
            <Chip key={c.id} selected={c.id === target} onClick={() => chooseColumn(c.id)}>
              {c.emoji && <span aria-hidden className="mr-1.5">{c.emoji}</span>}
              {c.name}
            </Chip>
          ))}
        </div>
      </fieldset>

      {booking.key && (
        <div className="mx-1 mt-5 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p id={`always-${booking.id}`} className="text-body font-semibold">
              {booking.merchant} immer hierhin
            </p>
            <p className="text-caption text-muted">
              Neue {booking.merchant}-Umsätze landen automatisch in {targetName}.
            </p>
          </div>
          <Switch checked={always} onChange={chooseAlways} aria-labelledby={`always-${booking.id}`} />
        </div>
      )}
    </Sheet>
  );
}
