"use client";

import { useEffect, useId, useMemo, useState, useTransition } from "react";

import {
  groupPickerRows,
  matchesPickerQuery,
  MAX_ASSIGN_AT_ONCE,
  MONTH_OFFSETS,
  monthsLosing,
  neighbourName,
  PICKER_GROUP_TITLE,
  placeLabel,
  type BookingTarget,
  type MonthOffset,
  type PickerRow,
} from "@/lib/booking-picker";
import { bookingDay } from "@/lib/category-bookings";
import { assignBookingsTo, loadAssignableBookings } from "@/lib/category-transaction-actions";
import type { YearMonth } from "@/lib/entry-match";
import { formatEuro } from "@/lib/format";
import { IconCheck, IconSearch } from "@/components/icons";
import { useNewEntry } from "@/components/useNewEntry";
import { sheetFooter } from "@/components/styles";
import { Button, Chip, SegmentedControl, Sheet, Skeleton, TextField, cx, focusRing } from "@/components/ui";
import { useSectionLabels } from "@/components/SectionLabelsProvider";

const WAYS = [
  { value: "booking", label: "Aus Umsätzen" },
  { value: "typed", label: "Selbst eintragen" },
] as const;

const TYPED_HINT = {
  EXPENSE: "Für alles, was du bar zahlst oder was noch abgebucht wird.",
  INCOME: "Für Geld, das nicht über dein Konto läuft oder noch kommt.",
  RUECKLAGE: "Für Geld, das du noch zurücklegen willst.",
} as const;

/**
 * "Neu" in a budget sheet (T3, Edu's pick A 2026-12-21): one place to add
 * something, either bookings from the list or a typed  Replaces the two
 * buttons "+ Eintrag" and "Umsatz zuweisen". Unmounts when it closes.
 */
export function AddSheet({
  monthId,
  month,
  target,
  hereName,
  typedEntries,
  onClose,
  onAdded,
}: {
  monthId: string;
  month: YearMonth;
  target: BookingTarget;
  /** "Lebensmittel", "Einnahmen". */
  hereName: string;
  /** False where typed entries don't count (Richtwert): only bookings then. */
  typedEntries: boolean;
  onClose: () => void;
  onAdded: () => Promise<void>;
}) {
  const [way, setWay] = useState<"booking" | "typed">("booking");
  /** The bookings to pick from, null while loading. */
  const [rows, setRows] = useState<PickerRow[] | null>(null);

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

  return (
    <Sheet open onClose={onClose} title={`Neu in ${hereName}`}>
      {typedEntries && (
        <SegmentedControl label="Was du hinzufügst" options={WAYS} value={way} onChange={setWay} />
      )}
      {/* Hidden, not unmounted: switching back keeps the selection. */}
      <div hidden={way !== "booking"}>
        <BookingPicker rows={rows} monthId={monthId} month={month} target={target} onClose={onClose} onAdded={onAdded} />
      </div>
      {way === "typed" && <TypedEntry monthId={monthId} target={target} onClose={onClose} />}
    </Sheet>
  );
}

/**
 * Bookings of the month and its neighbours that are not here yet, the open
 * ones first. Tap one or more, then assign. By hand, so no rule is learned
 * (catching up on old months must not change new bookings).
 */
function BookingPicker({
  rows,
  monthId,
  month,
  target,
  onClose,
  onAdded,
}: {
  /** Null while loading. */
  rows: PickerRow[] | null;
  monthId: string;
  month: YearMonth;
  target: BookingTarget;
  onClose: () => void;
  onAdded: () => Promise<void>;
}) {
  const sections = useSectionLabels();
  const [offset, setOffset] = useState<MonthOffset>(0);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, startTransition] = useTransition();
  const searchId = useId();
  const nameOf = (o: MonthOffset) => neighbourName(month.year, month.month, o);

  const found = useMemo(() => (rows ?? []).filter((r) => matchesPickerQuery(r, query)), [rows, query]);
  const groups = useMemo(() => groupPickerRows(found.filter((r) => r.monthOffset === offset)), [found, offset]);
  const elsewhere = query ? MONTH_OFFSETS.filter((o) => o !== offset && found.some((r) => r.monthOffset === o)) : [];
  const losing = monthsLosing(rows ?? [], picked);

  const toggle = (id: string) =>
    setPicked((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : list.length < MAX_ASSIGN_AT_ONCE ? [...list, id] : list,
    );

  function assign() {
    startTransition(async () => {
      if ((await assignBookingsTo(monthId, picked, target)) > 0) await onAdded();
      onClose();
    });
  }

  return (
    <>
      <div role="group" aria-label="Monat der Umsätze" className="mt-3 flex flex-wrap gap-2">
        {MONTH_OFFSETS.map((o) => (
          <Chip key={o} selected={o === offset} onClick={() => setOffset(o)}>
            {nameOf(o)}
          </Chip>
        ))}
      </div>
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
          {!query
            ? offset === 0
              ? `Keine weiteren Umsätze im ${nameOf(0)}.`
              : `Keine Umsätze im ${nameOf(offset)}.`
            : elsewhere.length > 0
              ? `Im ${nameOf(offset)} nichts gefunden, aber im ${elsewhere.map(nameOf).join(" und ")}.`
              : "Kein passender Umsatz gefunden."}
        </p>
      ) : (
        groups.map((g) => (
          <div key={g.group}>
            <h4 className="mx-1 mt-5 mb-1 flex justify-between text-micro font-bold tracking-[0.12em] text-muted uppercase">
              <span>{offset !== 0 && g.group === "assigned" ? "Zugeordnet" : PICKER_GROUP_TITLE[g.group]}</span>
              <span className="tabular-nums">{g.rows.length}</span>
            </h4>
            <ul>
              {g.rows.map((r) => (
                <li key={r.id}>
                  <PickerItem
                    row={r}
                    on={picked.includes(r.id)}
                    // A November income in December's Einnahmen: the month is what differs.
                    place={
                      target.kind === "section" && r.place === placeLabel(target.section, null, sections)
                        ? `zählt für ${nameOf(r.monthOffset)}`
                        : r.place
                    }
                    onToggle={() => toggle(r.id)}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}

      <div className={sheetFooter}>
        {losing.length > 0 && (
          <p role="status" className="mb-3 rounded-tile bg-accent/12 px-3.5 py-2.5 text-callout">
            Zählt dann für {nameOf(0)}, nicht mehr für {losing.map(nameOf).join(" und ")}.
          </p>
        )}
        <Button block disabled={picked.length === 0 || busy} onClick={assign}>
          {picked.length > 1 ? `${picked.length} Umsätze zuweisen` : "Umsatz zuweisen"}
        </Button>
      </div>
    </>
  );
}

/** One booking of the picker with its tick circle. */
function PickerItem({
  row,
  on,
  place,
  onToggle,
}: {
  row: PickerRow;
  on: boolean;
  /** Where it sits now, behind the date. */
  place: string | null;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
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
        <span className="block truncate text-body font-semibold">{row.merchant}</span>
        <span className="block truncate text-caption text-muted">
          {bookingDay(row.date)}
          {place ? ` · ${place}` : ""}
        </span>
      </span>
      <span className={cx("shrink-0 text-body font-bold tabular-nums", row.amount > 0 && "text-positive")}>
        {row.amount > 0 ? "+" : ""}
        {formatEuro(Math.abs(row.amount))}
      </span>
    </button>
  );
}

/** Name and amount of a typed entry; saving closes the sheet. */
function TypedEntry({
  monthId,
  target,
  onClose,
}: {
  monthId: string;
  target: BookingTarget;
  onClose: () => void;
}) {
  const { label, setLabel, amount, setAmount, labelRef, amountRef, ready, pending, save, onKeyDown } = useNewEntry({
    monthId,
    section: target.kind === "column" ? "EXPENSE" : target.section,
    columnId: target.kind === "column" ? target.columnId : null,
    onSaved: onClose,
  });

  // The person asked for the fields, so the keyboard may come up here.
  useEffect(() => {
    labelRef.current?.focus();
  }, [labelRef]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="mt-4 space-y-4"
    >
      <TextField
        ref={labelRef}
        label="Name"
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        enterKeyHint="next"
      />
      <TextField
        ref={amountRef}
        label="Betrag"
        hint={`${TYPED_HINT[target.kind === "column" ? "EXPENSE" : target.section]} Rechnen geht auch: =60+30`}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        onKeyDown={onKeyDown}
        inputMode="text"
        autoComplete="off"
        placeholder="0,00 €"
        enterKeyHint="done"
      />
      <Button type="submit" block disabled={!ready || pending}>
        Eintragen
      </Button>
    </form>
  );
}
