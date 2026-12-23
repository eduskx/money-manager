"use client";

import { useEffect, useState } from "react";

import { matchesPickerQuery, type PickerRow } from "@/lib/booking-picker";
import { bookingDay } from "@/lib/category-bookings";
import { loadAssignableBookings } from "@/lib/category-transaction-actions";
import { formatEuro } from "@/lib/format";
import { IconSearch } from "@/components/icons";
import { cx, focusRing, Sheet, Skeleton } from "@/components/ui";

/** The month's payments; a tap makes one an installment. */
export function PickBooking({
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
