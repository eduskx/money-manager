"use client";

import {
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
} from "react";

import { setColumnLimit } from "@/lib/actions";
import { daysInMonth, daysLeftOf, expectedSpend } from "@/lib/estimate";
import { loadColumnInsights } from "@/lib/estimate-actions";
import type { WeeklyHistory } from "@/lib/estimate";
import type { EntryTracking } from "@/lib/entry-pill";
import { formatAmountInput, formatEuro, formatEuroWhole } from "@/lib/format";
import { cx, focusRing } from "@/components/ui";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });

/** Pause after the last keystroke before the Richtwert is saved. */
const SAVE_DELAY_MS = 700;

function send(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return setColumnLimit(fd);
}

/**
 * The Richtwert of a category (sheet mode "Richtwert"): about X € per week
 * or per month, optionally following the last weeks' average. Below it
 * what the running month is expected to cost. Week bars and the
 * "Erkannt an" merchants were removed (P4, Edu 2026-12-21): Verlauf shows
 * the history, the merchant page the rules.
 */
export function EstimatePanel({
  column,
  actual,
  tracking,
  placeholder,
  showForecast = true,
}: {
  column: {
    id: string;
    budgetLimit: number | null;
    estimateWeekly: number | null;
    estimateAuto: boolean;
  };
  actual?: number;
  tracking: EntryTracking;
  /** Shown while no Richtwert is stored yet. */
  placeholder: string;
  /** False when the week boxes below already say what is still to come. */
  showForecast?: boolean;
}) {
  const storedWeekly = column.estimateWeekly !== null;
  // Both switches move with the tap. The amount in the other unit comes from
  // the server, until then the field is locked and faded.
  const [weekly, setWeekly] = useOptimistic(storedWeekly);
  const [auto, setAuto] = useOptimistic(column.estimateAuto);
  const converting = weekly !== storedWeekly;
  const amount = storedWeekly ? column.estimateWeekly : column.budgetLimit;
  const stored = amount === null ? "" : formatAmountInput(amount);
  const [value, setValue] = useState(stored);
  const [insights, setInsights] = useState<WeeklyHistory | null>(null);
  const [, startTransition] = useTransition();

  // A new stored value (auto adjust, period switch) replaces the field.
  const [lastStored, setLastStored] = useState(stored);
  if (stored !== lastStored) {
    setLastStored(stored);
    setValue(stored);
  }

  useEffect(() => {
    let live = true;
    loadColumnInsights(column.id).then((result) => {
      if (live) setInsights(result);
    });
    return () => {
      live = false;
    };
  }, [column.id, column.budgetLimit]);

  // Saved shortly after typing stops, not only on blur: on phones the sheet
  // often closes (drag, backdrop) without the field ever losing focus, and
  // the typed Richtwert was lost (Edu, 2026-12-19).
  const pending = useRef<{ raw: string; period: "week" | "month" } | null>(
    null,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    pending.current = null;
    if (next)
      void send({ id: column.id, limit: next.raw, period: next.period });
  }

  function change(next: string) {
    setValue(next);
    const raw = next.trim();
    pending.current =
      raw !== stored ? { raw, period: weekly ? "week" : "month" } : null;
    if (timer.current) clearTimeout(timer.current);
    // An emptied field removes the Richtwert, but only once the person is
    // done (blur, sheet closed), never mid-edit while typing a new one.
    timer.current =
      pending.current && raw ? setTimeout(flush, SAVE_DELAY_MS) : null;
  }

  // Leaving the page (or the panel) with a value still waiting saves it.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => {
    const onHide = () =>
      document.visibilityState === "hidden" && flushRef.current();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flushRef.current();
    };
  }, []);

  function save() {
    if (pending.current) startTransition(flush);
  }

  const month = tracking?.month ?? null;
  const daysLeft = month && tracking ? daysLeftOf(month, tracking.today) : null;
  const expected =
    showForecast &&
    month &&
    actual !== undefined &&
    tracking?.active &&
    column.budgetLimit !== null
      ? expectedSpend(column, actual, {
          days: daysInMonth(month.year, month.month),
          daysLeft,
        })
      : null;
  return (
    <div className="mt-3 flex flex-col gap-4">
      <label className="flex items-center justify-between gap-2 rounded-tile bg-sunken px-3 py-3">
        <span className="sr-only">Richtwert</span>
        <span className="relative">
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-body font-bold text-muted"
          >
            ≈
          </span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            placeholder={placeholder}
            readOnly={converting}
            onChange={(e) => change(e.target.value)}
            onBlur={save}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
              if (e.key === "Escape") change(stored);
            }}
            className={cx(
              "h-11 w-28 rounded-field border-[1.5px] border-accent bg-surface pr-7 pl-7 text-right text-body font-bold text-ink tabular-nums",
              "transition-opacity read-only:opacity-40",
              "outline-none placeholder:font-medium placeholder:text-faint focus-visible:ring-2 focus-visible:ring-accent/30",
            )}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-body font-bold text-muted"
          >
            €
          </span>
        </span>
        <span
          role="radiogroup"
          aria-label="Zeitraum"
          className="flex rounded-field bg-surface p-0.5"
        >
          {(["week", "month"] as const).map((p) => {
            const on = (p === "week") === weekly;
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={column.budgetLimit === null}
                onClick={() => {
                  if (on) return;
                  startTransition(async () => {
                    setWeekly(p === "week");
                    await send({ id: column.id, period: p });
                  });
                }}
                className={cx(
                  "min-h-10 rounded-[10px] px-2.5 text-callout font-semibold whitespace-nowrap disabled:opacity-40",
                  on ? "bg-accent text-on-accent" : "text-muted",
                  focusRing,
                )}
              >
                {p === "week" ? "pro Woche" : "pro Monat"}
              </button>
            );
          })}
        </span>
      </label>

      <div className="mx-1 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-body font-bold">Automatisch anpassen</div>
          <div className="text-caption text-muted">
            {insights?.average != null
              ? `In den letzten ${insights.weeks.length} Wochen waren es im Schnitt ${formatEuroWhole(insights.average)} pro Woche.`
              : "Klappt, sobald Umsätze aus 4 Wochen da sind."}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={auto}
          aria-label="Automatisch anpassen"
          disabled={column.budgetLimit === null}
          onClick={() =>
            startTransition(async () => {
              setAuto(!auto);
              await send({ id: column.id, auto: auto ? "0" : "1" });
            })
          }
          className={cx(
            "relative h-8 w-13 shrink-0 rounded-full transition-colors duration-(--motion-fast) disabled:opacity-40",
            auto ? "bg-accent" : "bg-line",
            focusRing,
          )}
        >
          <span
            aria-hidden
            className={cx(
              "absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-[left] duration-(--motion-fast)",
              auto ? "left-6" : "left-1",
            )}
          />
        </button>
      </div>

      {expected !== null && month && actual !== undefined && (
        <p className="rounded-tile bg-accent/12 px-4 py-3 text-callout leading-snug">
          <b>{monthName.format(new Date(month.year, month.month - 1))}:</b>{" "}
          bisher {formatEuro(actual)}
          {daysLeft !== null && daysLeft > 0 && (
            <>
              , dazu etwa {formatEuroWhole(expected - actual)} für{" "}
              {daysLeft === 1
                ? "den letzten Tag"
                : `die restlichen ${daysLeft} Tage`}
            </>
          )}
          . Das macht ungefähr <b>{formatEuroWhole(expected)}</b>. Gibst du mehr aus, steigt die Schätzung.
        </p>
      )}

    </div>
  );
}
