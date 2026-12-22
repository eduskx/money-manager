"use client";

import { useState } from "react";

import type { MonthRef } from "@/lib/month-params";
import { monthRange, monthRangeLabel, type MonthRange } from "@/lib/search-filters";
import { MonthPicker } from "@/components/MonthPicker";
import { Button, Sheet } from "@/components/ui";

const index = (m: MonthRef) => m.year * 12 + m.month;

/**
 * "Zeitraum" of Alle Umsätze (T5, Edu's pick A): a tap picks one month, a
 * second one makes it a range, a third starts over. The shortcuts apply at
 * once. Mount it to open it, so every opening starts from `value`.
 */
export function MonthRangePicker({
  value,
  today,
  max,
  onPick,
  onClose,
}: {
  value: MonthRange | null;
  today: MonthRef;
  /** Latest month that can be picked. */
  max: MonthRef;
  onPick: (range: MonthRange | null) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  // The first month tapped, while the next tap would close the range.
  const [start, setStart] = useState<MonthRef | null>(null);

  function tap(year: number, month: number) {
    const tapped = { year, month };
    setDraft(monthRange(start ?? tapped, tapped));
    setStart(start ? null : tapped);
  }

  const between = (year: number, month: number) => {
    const i = index({ year, month });
    return draft !== null && i > index(draft.from) && i < index(draft.to);
  };

  return (
    <Sheet open onClose={onClose} title="Zeitraum">
      <p className="mx-1 -mt-1 mb-3 text-callout text-muted">
        Tipp einen Monat an. Ein zweiter macht daraus einen Zeitraum.
      </p>
      <MonthPicker
        selected={draft?.from ?? null}
        selectedEnd={draft?.to}
        initialYear={(draft?.to ?? today).year}
        maxYear={max.year}
        isLocked={(year, month) => index({ year, month }) > index(max)}
        isTinted={between}
        tintLabel="im Zeitraum"
        onPick={tap}
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => onPick({ from: today, to: today })}>
          Dieser Monat
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPick({ from: { year: today.year, month: 1 }, to: { year: today.year, month: 12 } })}
        >
          Dieses Jahr
        </Button>
        <Button variant="outline" size="sm" onClick={() => onPick(null)}>
          Alle Monate
        </Button>
      </div>
      <Button block className="mt-5" disabled={!draft} onClick={() => onPick(draft)}>
        {draft ? `${monthRangeLabel(draft)} anzeigen` : "Monat wählen"}
      </Button>
    </Sheet>
  );
}
