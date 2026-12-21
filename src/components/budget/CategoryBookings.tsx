"use client";

import { useCallback, useEffect, useId, useMemo, useState, useTransition, type ReactNode } from "react";

import {
  bookingDay,
  bookingHeading,
  bookingSubline,
  cleanCustomTitle,
  MAX_CUSTOM_TITLE,
  type CategoryTransaction,
} from "@/lib/category-bookings";
import {
  groupPickerRows,
  matchesPickerQuery,
  MAX_ASSIGN_AT_ONCE,
  PICKER_GROUP_TITLE,
  type BookingTarget,
  type PickerRow,
} from "@/lib/booking-picker";
import {
  assignBookingsTo,
  clearColumnEntries,
  loadAssignableBookings,
  loadTargetTransactions,
  moveTransaction,
  renameTransaction,
  takeOutTransaction,
} from "@/lib/category-transaction-actions";
import { formatEuro } from "@/lib/format";
import { IconCheck, IconPlus, IconSearch } from "@/components/icons";
import { Button, Chip, Sheet, Skeleton, Switch, TextField } from "@/components/ui";
import { cx, focusRing } from "@/components/ui";

export type ColumnOption = { id: string; name: string; emoji: string | null };

type Place = BookingTarget | { kind: "ignore" };

const SECTION_NAME = { INCOME: "Einnahmen", RUECKLAGE: "Rücklagen" } as const;

function sameplace(a: Place, b: Place): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "column" && b.kind === "column") return a.columnId === b.columnId;
  if (a.kind === "section" && b.kind === "section") return a.section === b.section;
  return true;
}

/**
 * The bookings of a budget sheet in a real month: a category (L3, since
 * Granola 2026-12-20 every category, not only Richtwerte), Einnahmen or
 * Rücklagen. A tap opens a booking: own title, where it belongs, "‹Händler›
 * immer hierhin", take it out. "Umsatz zuweisen" pulls in any booking of
 * the month (Edu's pick A).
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
  monthName,
  children,
}: {
  monthId: string;
  target: BookingTarget;
  active: boolean;
  /** Shown on every row: the category's emoji, or the section's sign. */
  icon: string;
  /** The month's categories, for moving a booking. */
  columns: ColumnOption[];
  /** Richtwert only: typed entries that now count twice (banner). */
  entryCount?: number;
  /** "Dezember". */
  monthName: string;
  /** What sits between the bookings and "Umsatz zuweisen": the typed entries. */
  children?: ReactNode;
}) {
  const [items, setItems] = useState<CategoryTransaction[] | null>(null);
  const [selected, setSelected] = useState<CategoryTransaction | null>(null);
  const [picking, setPicking] = useState(false);
  const [clearing, startClearing] = useTransition();
  const targetKey = target.kind === "column" ? target.columnId : target.section;
  const hereName =
    target.kind === "column" ? (columns.find((c) => c.id === target.columnId)?.name ?? "") : SECTION_NAME[target.section];

  const reload = useCallback(async () => {
    setItems((await loadTargetTransactions(monthId, target)) ?? []);
    // `target` is identified by targetKey; the object is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthId, targetKey]);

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

  function clearEntries() {
    if (target.kind !== "column") return;
    const word = entryCount === 1 ? "Eintrag" : "Einträge";
    if (!window.confirm(`${entryCount} getippte ${word} dieser Kategorie löschen? Die Umsätze bleiben.`)) return;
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
              {entryCount} getippte {entryCount === 1 ? "Eintrag doppelt" : "Einträge doppeln"} diese Umsätze
            </span>
            <span className="text-muted">Sie zählen nicht mehr mit, die Umsätze reichen.</span>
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
        <Button variant="outline" block onClick={() => setPicking(true)}>
          <IconPlus className="h-4 w-4" />
          Umsatz zuweisen
        </Button>
      </div>

      {selected && (
        <BookingSheet
          key={selected.id}
          booking={selected}
          icon={icon}
          monthId={monthId}
          here={target}
          hereName={hereName}
          columns={columns}
          onClose={() => setSelected(null)}
          onChanged={reload}
        />
      )}

      {picking && (
        <AssignSheet
          monthId={monthId}
          target={target}
          hereName={hereName}
          monthName={monthName}
          onClose={() => setPicking(false)}
          onAssigned={reload}
        />
      )}
    </>
  );
}

function BookingSheet({
  booking,
  icon,
  monthId,
  here,
  hereName,
  columns,
  onClose,
  onChanged,
}: {
  booking: CategoryTransaction;
  icon: string;
  monthId: string;
  here: BookingTarget;
  hereName: string;
  columns: ColumnOption[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [title, setTitle] = useState(booking.customTitle ?? "");
  const [saved, setSaved] = useState(booking.customTitle ?? "");
  const [place, setPlace] = useState<Place>(here);
  const [always, setAlways] = useState(booking.ruleHere);
  const [busy, startTransition] = useTransition();
  const valid = cleanCustomTitle(title) !== undefined;

  const places: { place: Place; label: string; emoji: string | null }[] = [
    ...columns.map((c) => ({ place: { kind: "column", columnId: c.id } as Place, label: c.name, emoji: c.emoji })),
    { place: { kind: "section", section: "INCOME" }, label: "Einnahme", emoji: null },
    { place: { kind: "section", section: "RUECKLAGE" }, label: "Rücklage", emoji: null },
    { place: { kind: "ignore" }, label: "Ignorieren", emoji: null },
  ];
  const placeName = places.find((p) => sameplace(p.place, place))?.label ?? "";
  const stillHere = sameplace(place, here);

  // Saves the title once, on blur, Enter and when the sheet closes (a
  // closing sheet takes the focus away without a blur we could rely on).
  function saveTitle() {
    if (!valid || title.trim() === saved.trim()) return;
    setSaved(title);
    startTransition(async () => {
      if (await renameTransaction(booking.id, title)) await onChanged();
    });
  }

  function move(next: Place, learn: boolean) {
    startTransition(async () => {
      if (await moveTransaction(booking.id, monthId, next, learn)) await onChanged();
    });
  }

  function choose(next: Place) {
    if (sameplace(next, place)) return;
    setPlace(next);
    move(next, always && next.kind !== "ignore");
  }

  function chooseAlways(next: boolean) {
    setAlways(next);
    // Switching on teaches the rule now; off only stops the next move from
    // learning (the existing rule stays, it can be changed under Regeln).
    if (next) move(place, true);
  }

  function takeOut() {
    startTransition(async () => {
      // A rule that sends the merchant here would put it straight back.
      if (await takeOutTransaction(booking.id, always)) {
        await onChanged();
        onClose();
      }
    });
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
        <legend className="text-caption font-semibold text-muted">Gehört zu</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {places.map((p) => (
            <Chip key={p.label} selected={sameplace(p.place, place)} onClick={() => choose(p.place)}>
              {p.emoji && <span aria-hidden className="mr-1.5">{p.emoji}</span>}
              {p.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      {booking.key && place.kind !== "ignore" && (
        <div className="mx-1 mt-5 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p id={`always-${booking.id}`} className="text-body font-semibold">
              {booking.merchant} immer hierhin
            </p>
            <p className="text-caption text-muted">
              Neue {booking.merchant}-Umsätze landen automatisch in {placeName}.
            </p>
          </div>
          <Switch checked={always} onChange={chooseAlways} aria-labelledby={`always-${booking.id}`} />
        </div>
      )}

      {stillHere && (
        <div className="mx-1 mt-6">
          <Button
            variant="outline"
            block
            disabled={busy}
            onClick={takeOut}
            className="text-red-600 dark:text-red-400"
          >
            Aus {hereName} nehmen
          </Button>
          <p className="mt-1.5 text-center text-caption text-muted">
            Der Umsatz kommt zurück zu „Zu prüfen“.
            {always && booking.key ? ` Die Regel „${booking.merchant} immer hierhin“ fällt weg.` : ""}
          </p>
        </div>
      )}
    </Sheet>
  );
}

/**
 * "Umsatz zuweisen": every booking of the month not already here, the open
 * ones first. Tap to pick one or more, then "zuweisen". By hand, so no rule
 * is learned (catching up on old months must not change new bookings).
 */
function AssignSheet({
  monthId,
  target,
  hereName,
  monthName,
  onClose,
  onAssigned,
}: {
  monthId: string;
  target: BookingTarget;
  hereName: string;
  monthName: string;
  onClose: () => void;
  onAssigned: () => Promise<void>;
}) {
  const [rows, setRows] = useState<PickerRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, startTransition] = useTransition();
  const searchId = useId();

  useEffect(() => {
    let stale = false;
    loadAssignableBookings(monthId, target).then((list) => {
      if (!stale) setRows(list ?? []);
    });
    return () => {
      stale = true;
    };
    // Loaded once per opening; the sheet unmounts when it closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = useMemo(
    () => groupPickerRows((rows ?? []).filter((r) => matchesPickerQuery(r, query))),
    [rows, query],
  );

  const toggle = (id: string) =>
    setPicked((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : list.length < MAX_ASSIGN_AT_ONCE ? [...list, id] : list,
    );

  function assign() {
    startTransition(async () => {
      if ((await assignBookingsTo(monthId, picked, target)) > 0) await onAssigned();
      onClose();
    });
  }

  return (
    <Sheet open onClose={onClose} title="Umsatz zuweisen">
      <p className="mx-1 -mt-1 text-caption text-muted">
        Alle Umsätze im {monthName}. Ausgewählte landen in {hereName}.
      </p>
      <label htmlFor={searchId} className="sr-only">
        Suchen nach Name oder Betrag
      </label>
      <div className="mt-3 flex min-h-12 items-center gap-2 rounded-field bg-sunken px-3.5">
        <IconSearch className="h-5 w-5 shrink-0 text-faint" />
        <input
          id={searchId}
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Name oder Betrag"
          className="min-w-0 flex-1 bg-transparent py-3 text-body text-ink outline-none placeholder:text-faint"
        />
      </div>

      {rows === null ? (
        <div className="mt-4 space-y-2" aria-hidden>
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : groups.length === 0 ? (
        <p className="mx-1 mt-5 text-callout text-muted">
          {query ? "Kein passender Umsatz gefunden." : `Keine weiteren Umsätze im ${monthName}.`}
        </p>
      ) : (
        groups.map((g) => (
          <div key={g.group}>
            <h4 className="mx-1 mt-5 mb-1 flex justify-between text-micro font-bold tracking-[0.12em] text-muted uppercase">
              <span>{PICKER_GROUP_TITLE[g.group]}</span>
              <span className="tabular-nums">{g.rows.length}</span>
            </h4>
            <ul>
              {g.rows.map((r) => {
                const on = picked.includes(r.id);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(r.id)}
                      className={cx(
                        "flex w-full min-w-0 items-center gap-3 rounded-tile px-2 py-2.5 text-left transition-colors duration-(--motion-fast)",
                        on ? "bg-accent/12" : "hover:bg-sunken",
                        focusRing,
                      )}
                    >
                      <span
                        aria-hidden
                        className={cx(
                          "grid h-6 w-6 shrink-0 place-items-center rounded-full",
                          on ? "bg-accent text-on-accent" : "border-2 border-faint",
                        )}
                      >
                        {on && <IconCheck className="h-3.5 w-3.5 [stroke-width:3]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-semibold">{r.merchant}</span>
                        <span className="block truncate text-caption text-muted">
                          {bookingDay(r.date)}
                          {r.place ? ` · ${r.place}` : ""}
                        </span>
                      </span>
                      <span
                        className={cx(
                          "shrink-0 text-body font-bold tabular-nums",
                          r.amount > 0 && "text-positive",
                        )}
                      >
                        {r.amount > 0 ? "+" : ""}
                        {formatEuro(Math.abs(r.amount))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}

      <div className="sticky bottom-0 -mx-5 mt-4 bg-surface px-5 pt-2 pb-1">
        <Button block disabled={picked.length === 0 || busy} onClick={assign}>
          {picked.length > 1 ? `${picked.length} Umsätze zuweisen` : "Umsatz zuweisen"}
        </Button>
      </div>
    </Sheet>
  );
}
