"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import type { PickerRow } from "@/lib/booking-picker";
import { matchesPickerQuery } from "@/lib/booking-picker";
import { bookingDay } from "@/lib/category-bookings";
import { loadAssignableBookings } from "@/lib/category-transaction-actions";
import { parseAmount } from "@/lib/calc";
import { formatEuro } from "@/lib/format";
import { MAX_INSTALLMENTS, MIN_INSTALLMENTS, type InstallmentOverview } from "@/lib/installments";
import { createInstallment, loadPlanSuggestionList } from "@/lib/plan-from-booking-actions";
import { setSectionEmoji } from "@/lib/section-label-actions";
import { STANDARD_INSTALLMENT_EMOJI } from "@/lib/section-labels";
import type { PlanSuggestion } from "@/lib/plan-suggestions";
import { PLAN_FAILED } from "@/components/transactions/BookingRepeat";
import { useAssign } from "@/components/transactions/useAssign";
import { EditableHead } from "@/components/EditableHead";
import { IconSearch } from "@/components/icons";
import { Button, Chip, cx, focusRing, Sheet, Skeleton, Stepper, TextField } from "@/components/ui";

import { categoryIcon } from "./column-status";
import { GroupHeading } from "./GroupHeading";
import { InstallmentSegments } from "./InstallmentSegments";
import { TileTrigger } from "./TileTrigger";

/** A category with fixed amounts, the only kind an installment can live in. */
export type InstallmentColumn = {
  id: string;
  name: string;
  emoji: string | null;
  fixed: boolean;
  budgetLimit: number | null;
};

/** More monthly charges than this would bury the installments. */
const MAX_MONTHLY_HINTS = 5;

/**
 * The Raten row of the Monat tab (P7) and its sheet (T2, Edu's pick A,
 * 2026-12-22): running installments with their progress, charges that look
 * like an installment, and two ways to add one: from a booking or typed.
 * The row stays without installments, else nobody finds them.
 */
export function InstallmentsRow({
  overview,
  emoji,
  monthId,
  monthName,
  hasBookings,
  columns,
}: {
  overview: InstallmentOverview;
  /** The household's own emoji, null = the standard one. */
  emoji: string | null;
  monthId: string;
  monthName: string;
  /** Bank data: suggestions and picking a booking make sense. */
  hasBookings: boolean;
  columns: InstallmentColumn[];
}) {
  const [open, setOpen] = useState(false);
  const { items, monthTotal, remainingTotal } = overview;
  const title = items.length === 0 ? "Raten" : items.length === 1 ? "1 Rate läuft" : `${items.length} Raten laufen`;
  const detail =
    items.length === 0
      ? "Noch keine eingetragen"
      : `${formatEuro(monthTotal)} im ${monthName} · noch ${formatEuro(remainingTotal)} offen`;

  return (
    <>
      <TileTrigger
        anchor="raten"
        label={`${title}: ${detail}. Raten anzeigen`}
        onOpen={() => setOpen(true)}
        className="mt-3 flex-row items-center gap-3"
      >
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-[20px]">
          {emoji ?? STANDARD_INSTALLMENT_EMOJI}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold leading-snug">{title}</span>
          <span className="block text-[13px] text-muted tabular-nums">{detail}</span>
        </span>
        <span aria-hidden className="text-muted">
          ›
        </span>
      </TileTrigger>

      <Sheet open={open} onClose={() => setOpen(false)} title="Raten" hideTitle>
        {/* Only the emoji can change (Edu, 2026-12-23), the name stays. */}
        <EditableHead
          id="INSTALLMENTS"
          name="Raten"
          icon={{ value: emoji, fallback: STANDARD_INSTALLMENT_EMOJI, action: setSectionEmoji }}
        />
        {open && (
          <InstallmentsSheet
            overview={overview}
            monthId={monthId}
            monthName={monthName}
            hasBookings={hasBookings}
            columns={columns}
          />
        )}
      </Sheet>
    </>
  );
}

function SheetHeading(props: { label: string; count: number }) {
  return (
    <div className="mt-5">
      <GroupHeading {...props} />
    </div>
  );
}

function InstallmentsSheet({
  overview: { items, remainingTotal },
  monthId,
  monthName,
  hasBookings,
  columns,
}: {
  overview: InstallmentOverview;
  monthId: string;
  monthName: string;
  hasBookings: boolean;
  columns: InstallmentColumn[];
}) {
  const [suggestions, setSuggestions] = useState<PlanSuggestion[] | null>(hasBookings ? null : []);
  const [adding, setAdding] = useState<"pick" | "type" | null>(null);

  const load = useCallback(() => {
    if (!hasBookings) return;
    // Suggestions are an extra: without them the sheet still works.
    loadPlanSuggestionList().then(setSuggestions, () => setSuggestions([]));
  }, [hasBookings]);
  useEffect(load, [load]);
  const { openSheet, ui } = useAssign(load);

  const likely = suggestions?.filter((s) => s.kind === "installment") ?? [];
  const monthly = suggestions?.filter((s) => s.kind === "fixed" && s.repeatMonths === 1).slice(0, MAX_MONTHLY_HINTS) ?? [];

  const suggestionList = (list: PlanSuggestion[]) => (
    <ul className="mt-1.5 divide-y divide-line rounded-card bg-sunken">
      {list.map((s) => (
        <li key={s.transactionId} className="flex min-h-16 items-center gap-3 px-4 py-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-bold">{s.name}</span>
            <span className="block text-caption text-muted tabular-nums">
              {formatEuro(s.cents / 100)} ·{" "}
              {s.installment
                ? `Rate ${s.installment.number} von ${s.installment.count}`
                : s.bookings === 1
                  ? "1 Zahlung"
                  : `${s.bookings} Zahlungen`}
            </span>
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-label={`${s.name} als Rate eintragen`}
            className="text-accent"
            onClick={() =>
              openSheet({
                id: s.transactionId,
                title: s.name,
                amount: -s.cents / 100,
                currency: "EUR",
                assigned: s.columnId !== null,
                asRate: true,
              })
            }
          >
            Als Rate
          </Button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <p className="mx-1 mt-2.5 text-callout text-muted tabular-nums">
        {items.length > 0
          ? `Noch ${formatEuro(remainingTotal)} offen`
          : "Trag ein, was du abzahlst. Die App zählt mit und hört nach der letzten Rate auf."}
      </p>

      {items.length > 0 && (
        <>
          <SheetHeading label="Laufen" count={items.length} />
          <ul className="mt-1.5 space-y-2.5">
            {items.map((i) => (
              <li key={i.id} className="rounded-card bg-sunken px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="min-w-0 flex-1 truncate text-body font-bold">{i.label}</span>
                  <span className="shrink-0 rounded-full bg-accent/12 px-2.5 py-0.5 text-caption font-semibold text-accent tabular-nums">
                    Rate {i.number} von {i.count}
                  </span>
                  <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(i.amount)}</span>
                </div>
                <InstallmentSegments number={i.number} count={i.count} className="my-2.5" />
                <p className="text-caption text-muted tabular-nums">
                  noch {formatEuro(i.remaining)} · bis {i.lastLabel} · {i.columnName}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}

      {suggestions === null ? (
        <Skeleton className="mt-5 h-28" />
      ) : (
        <>
          {likely.length > 0 && (
            <>
              <SheetHeading label="Sieht nach einer Rate aus" count={likely.length} />
              {suggestionList(likely)}
            </>
          )}
          {monthly.length > 0 && (
            <>
              <SheetHeading label="Kommt jeden Monat" count={monthly.length} />
              {suggestionList(monthly)}
            </>
          )}
        </>
      )}

      <div className="mt-5 space-y-2">
        {hasBookings && (
          <Button variant="outline" block onClick={() => setAdding("pick")}>
            Umsatz aus der Liste wählen
          </Button>
        )}
        <Button variant="outline" block onClick={() => setAdding("type")}>
          Selbst eintragen
        </Button>
      </div>

      {adding === "pick" && (
        <PickBooking
          monthId={monthId}
          monthName={monthName}
          onClose={() => setAdding(null)}
          onPick={(row) => {
            setAdding(null);
            openSheet({
              id: row.id,
              title: row.merchant,
              amount: row.amount,
              currency: "EUR",
              date: row.date,
              assigned: row.group === "assigned",
              asRate: true,
            });
          }}
        />
      )}
      {adding === "type" && (
        <NewInstallment
          columns={columns.filter((c) => c.budgetLimit === null)}
          monthName={monthName}
          onClose={() => setAdding(null)}
        />
      )}
      {ui}
    </>
  );
}

/** The month's payments; a tap makes one an installment. */
function PickBooking({
  monthId,
  monthName,
  onClose,
  onPick,
}: {
  monthId: string;
  monthName: string;
  onClose: () => void;
  onPick: (row: PickerRow) => void;
}) {
  const [rows, setRows] = useState<PickerRow[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let stale = false;
    // Every booking of the month outside Rücklagen: money put aside is no installment.
    loadAssignableBookings(monthId, { kind: "section", section: "RUECKLAGE" }).then((list) => {
      if (!stale) setRows((list ?? []).filter((r) => r.amount < 0 && r.group !== "ignored"));
    });
    return () => {
      stale = true;
    };
  }, [monthId]);

  const shown = (rows ?? []).filter((r) => matchesPickerQuery(r, query)).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Sheet open onClose={onClose} title="Welcher Umsatz ist eine Rate?">
      <label className="flex min-h-12 items-center gap-2 rounded-field bg-sunken px-3.5">
        <span className="sr-only">Suchen nach Name oder Betrag</span>
        <IconSearch className="h-5 w-5 shrink-0 text-faint" />
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Name oder Betrag"
          className="min-w-0 flex-1 bg-transparent py-3 text-body text-ink outline-none placeholder:text-faint"
        />
      </label>
      {rows === null ? (
        <Skeleton className="mt-4 h-40" />
      ) : shown.length === 0 ? (
        <p className="mx-1 mt-5 text-callout text-muted">
          {query ? "Kein passender Umsatz gefunden." : `Noch keine Ausgaben im ${monthName}.`}
        </p>
      ) : (
        <ul className="mt-3">
          {shown.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onPick(r)}
                className={cx(
                  "flex min-h-14 w-full min-w-0 items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
                  focusRing,
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{r.merchant}</span>
                  <span className="block truncate text-caption text-muted">
                    {bookingDay(r.date)}
                    {r.place ? ` · ${r.place}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(-r.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

/** "Selbst eintragen": an installment without a booking, e.g. one that starts next week. */
function NewInstallment({
  columns,
  monthName,
  onClose,
}: {
  columns: InstallmentColumn[];
  monthName: string;
  onClose: () => void;
}) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [columnId, setColumnId] = useState((columns.find((c) => c.fixed) ?? columns[0])?.id ?? null);
  const [count, setCount] = useState(6);
  const [number, setNumber] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const cents = Math.round((parseAmount(amount) ?? 0) * 100);

  function save() {
    if (!label.trim() || cents <= 0 || !columnId) {
      setError("Trag einen Namen und einen Betrag ein.");
      return;
    }
    startTransition(async () => {
      const result = await createInstallment({ columnId, label: label.trim(), cents, count, number });
      if (result.ok) onClose();
      else setError(PLAN_FAILED[result.reason]);
    });
  }

  return (
    <Sheet open onClose={onClose} title="Neue Rate">
      {columns.length === 0 ? (
        <p className="mx-1 text-callout text-muted">
          Für Raten brauchst du eine Kategorie mit festen Beträgen. Leg unter „Monat“ zuerst eine an.
        </p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <TextField
            label="Name"
            placeholder="z. B. Handy"
            value={label}
            maxLength={80}
            onChange={(e) => setLabel(e.target.value)}
          />
          <TextField
            label="Betrag pro Rate"
            placeholder="0,00 €"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {columns.length > 1 && (
            <fieldset>
              <legend className="mx-1 text-caption font-semibold text-muted">Kategorie</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {columns.map((c) => (
                  <Chip key={c.id} selected={columnId === c.id} onClick={() => setColumnId(c.id)}>
                    <span aria-hidden className="mr-1.5">
                      {categoryIcon(c)}
                    </span>
                    {c.name}
                  </Chip>
                ))}
              </div>
            </fieldset>
          )}
          <Stepper
            label="Wie viele Raten insgesamt?"
            value={count}
            min={Math.max(MIN_INSTALLMENTS, number)}
            max={MAX_INSTALLMENTS}
            onChange={setCount}
          />
          <Stepper
            label={`Die wievielte ist die im ${monthName}?`}
            value={number}
            min={1}
            max={count}
            onChange={setNumber}
          />
          {error && (
            <p role="alert" className="mx-1 text-callout font-semibold text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
          <Button type="submit" block disabled={busy}>
            Fertig
          </Button>
        </form>
      )}
    </Sheet>
  );
}
