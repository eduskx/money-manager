"use client";

import { useState, useTransition } from "react";

import { clearBudgetStart, setBudgetStart } from "@/lib/budget-start-actions";
import type {
  BudgetStart,
  OpeningSuggestion,
  YearMonth,
} from "@/lib/budget-start";
import { parseAmount } from "@/lib/calc";
import { formatAmountInput, formatEuro } from "@/lib/format";
import { IconChevronRight } from "@/components/icons";
import { MonthPicker, MonthPickerLegend } from "@/components/MonthPicker";
import {
  AmountField,
  Button,
  cx,
  focusRing,
  Sheet,
  Toast,
  useToast,
} from "@/components/ui";

export type StartOptionView = YearMonth & {
  suggestion: OpeningSuggestion | null;
};

const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long" });
const monthYear = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  year: "numeric",
});
const dayMonth = new Intl.DateTimeFormat("de-DE", {
  day: "numeric",
  month: "numeric",
  timeZone: "UTC",
});

const asDate = ({ year, month }: YearMonth) => new Date(year, month - 1, 1);
const sameMonth = (a: YearMonth | null, b: YearMonth) =>
  a !== null && a.year === b.year && a.month === b.month;

/** "31.10.": the last day before the start month. */
function dayBefore({ year, month }: YearMonth): string {
  return dayMonth.format(new Date(Date.UTC(year, month - 1, 0)));
}

/**
 * Profil > Budget > Startpunkt (Edu's pick A, 2026-12-18): a row with the
 * current start point; a tap opens the sheet to set it. Earlier months stay
 * but stop counting; the start month begins with the opening balance,
 * suggested from the bank balance when there is one.
 */
export function BudgetStartRow({
  start,
  options,
  readOnly,
}: {
  start: BudgetStart | null;
  options: StartOptionView[];
  readOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const summary = start
    ? `Ab ${monthYear.format(asDate(start))} · Start mit ${formatEuro(start.opening)}`
    : "Zählt ab deinem ersten Monat";

  return (
    <>
      <li className="border-line not-first:border-t">
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={readOnly || options.length === 0}
          className={cx(
            "-mx-2 flex min-h-14 w-[calc(100%+1rem)] items-center gap-3 rounded-tile px-2 py-3 text-left",
            "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken disabled:hover:bg-transparent",
            focusRing,
          )}
        >
          <span className="min-w-0 flex-1 text-body">
            Startpunkt
            <span className="block truncate text-caption text-muted">
              {summary}
            </span>
          </span>
          <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
        </button>
      </li>
      {open && (
        <BudgetStartSheet
          start={start}
          options={options}
          onClose={() => setOpen(false)}
          onSaved={(text) => toast.show({ text })}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

function BudgetStartSheet({
  start,
  options,
  onClose,
  onSaved,
}: {
  start: BudgetStart | null;
  options: StartOptionView[];
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  // Preselect the current start, else the newest month before the current one.
  const initial =
    options.find((o) => sameMonth(start, o)) ??
    options[Math.max(0, options.length - 2)];
  const [chosen, setChosen] = useState<StartOptionView>(initial);
  const [amount, setAmount] = useState(() =>
    formatAmountInput(
      start && sameMonth(start, initial)
        ? start.opening
        : (initial.suggestion?.amount ?? 0),
    ),
  );
  const [touched, setTouched] = useState(start !== null);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const value = parseAmount(amount);
  const name = monthLong.format(asDate(chosen));

  function pick(o: StartOptionView) {
    setChosen(o);
    // A typed amount stays; an untouched one follows the bank's suggestion.
    if (!touched && o.suggestion)
      setAmount(formatAmountInput(o.suggestion.amount));
  }

  function run(action: () => Promise<boolean>, text: string) {
    startTransition(async () => {
      if (!(await action())) {
        setFailed(true);
        return;
      }
      onSaved(text);
      onClose();
    });
  }

  const findOption = (year: number, month: number) =>
    options.find((o) => o.year === year && o.month === month);

  const s = chosen.suggestion;
  return (
    <Sheet open onClose={onClose} title="Startpunkt">
      <p className="text-callout text-muted">
        Ab hier rechnet die App. Frühere Monate bleiben gespeichert, zählen aber
        nicht mehr mit.
      </p>

      <fieldset className="mt-5">
        <legend className="text-caption font-semibold text-muted">
          Startmonat
        </legend>
        <MonthPicker
          selected={chosen}
          initialYear={chosen.year}
          minYear={options[0].year}
          maxYear={options[options.length - 1].year}
          isLocked={(y, m) => findOption(y, m) === undefined}
          isTinted={(y, m) => findOption(y, m) !== undefined}
          tintLabel="mit Plan"
          onPick={(y, m) => {
            const o = findOption(y, m);
            if (o) pick(o);
          }}
        />
        <div className="mt-3">
          <MonthPickerLegend>Getönt = Monat mit Plan, nur die sind wählbar</MonthPickerLegend>
        </div>
      </fieldset>

      <AmountField
        className="mt-5"
        label="Geld auf dem Girokonto zum Start"
        value={amount}
        onChange={(e) => {
          setAmount(e.target.value);
          setTouched(true);
        }}
      />

      {s ? (
        <div className="mt-3 rounded-tile bg-sunken px-4 py-3 text-callout">
          <p>
            Vorschlag laut Bank:{" "}
            <b className="tabular-nums">{formatEuro(s.amount)}</b>
            {touched && value !== s.amount && (
              <button
                type="button"
                onClick={() => {
                  setAmount(formatAmountInput(s.amount));
                  setTouched(false);
                }}
                className={cx(
                  "ml-2 font-semibold text-accent underline-offset-2 hover:underline",
                  focusRing,
                )}
              >
                Übernehmen
              </button>
            )}
          </p>
          <p className="mt-1 text-muted tabular-nums">
            Kontostand am {dayBefore(chosen)}: {formatEuro(s.atStart)}
            {s.countedLater !== 0
              ? `, ohne ${formatEuro(s.countedLater)}, die schon für ${name} oder später zählen (zum Beispiel das Gehalt vom Monatsende).`
              : `. Steckt darin Geld, das schon für ${name} zählt (Gehalt vom Monatsende), zieh es ab.`}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-callout text-muted">
          Trag ein, was am {dayBefore(chosen)} auf dem Konto war. Geld, das
          schon für {name} zählt (zum Beispiel das Gehalt vom Monatsende), lass
          weg, sonst zählt es doppelt.
        </p>
      )}

      {failed && (
        <p
          role="alert"
          className="mt-4 text-callout text-red-700 dark:text-red-400"
        >
          Das hat nicht geklappt. Bitte versuch es noch einmal.
        </p>
      )}
      <Button
        size="lg"
        block
        className="mt-5"
        disabled={pending || value === null}
        onClick={() =>
          run(
            () =>
              setBudgetStart({
                year: chosen.year,
                month: chosen.month,
                opening: value ?? 0,
              }),
            `Die App rechnet ab ${name}`,
          )
        }
      >
        {pending ? "Wird gespeichert …" : `Ab ${name} starten`}
      </Button>
      {start && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            run(
              clearBudgetStart,
              "Die App rechnet wieder ab deinem ersten Monat",
            )
          }
          className={cx(
            "mx-auto mt-3 block min-h-11 px-3 text-callout font-semibold text-muted",
            focusRing,
          )}
        >
          Startpunkt entfernen
        </button>
      )}
    </Sheet>
  );
}
