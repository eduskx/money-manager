import { formatEuro } from "@/lib/format";
import { cx } from "@/components/ui";

import type { BudgetSummary } from "./budget-summary";

// Colors of the split bar, all derived from the color world's roles.
const SEGMENT_CLASS = {
  ausgaben: "bg-accent",
  ruecklagen: "bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))]",
  frei: "bg-sunken",
} as const;

/**
 * The Saldo of a month or the template, slim and without a filled tile
 * (Budget variant B): the planned amount, one bar that splits the income into
 * Ausgaben, Rücklagen and what stays free, and for real months the actual
 * Saldo so far.
 */
export function SaldoSummary({ summary }: { summary: BudgetSummary }) {
  const { saldo, over, split, ist } = summary;
  const spoken = split.map((s) => `${s.label} ${formatEuro(s.amount)}`).join(", ");

  return (
    <section aria-labelledby="saldo-heading" className="min-w-0 px-1">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="saldo-heading" className="text-[13px] text-muted">
            Saldo
          </h2>
          <p className="text-[clamp(2rem,9vw,2.5rem)] font-bold leading-tight tracking-tight tabular-nums">
            {formatEuro(saldo)}
          </p>
        </div>
        <span
          className={cx(
            "mb-1.5 shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold",
            over
              ? "bg-[color-mix(in_srgb,var(--warning)_14%,var(--surface))] text-warning"
              : "bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] text-accent",
          )}
        >
          {over ? "über Plan" : "bleibt frei"}
        </span>
      </div>

      <div role="img" aria-label={`Aufteilung der Einnahmen laut Plan: ${spoken}`} className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {split.map((s) =>
          s.percent > 0 ? (
            <span key={s.key} className={cx("block h-full", SEGMENT_CLASS[s.key])} style={{ width: `${s.percent}%` }} />
          ) : null,
        )}
        {split.every((s) => s.percent === 0) && <span className="block h-full flex-1 bg-sunken" />}
      </div>
      <ul aria-hidden className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted tabular-nums">
        {split.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className={cx("h-2 w-2 rounded-[2px]", SEGMENT_CLASS[s.key])} />
            {s.label} {formatEuro(s.amount)}
          </li>
        ))}
      </ul>

      {ist && (
        <p className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-2.5 text-[13px] tabular-nums">
          <span className="text-muted">Ist bisher</span>
          <span className="font-semibold text-ink">
            {formatEuro(ist.saldo)}
          </span>
          <span className="basis-full text-[12px] text-faint">
            {formatEuro(ist.income)} rein, {formatEuro(ist.expenses)} ausgegeben, {formatEuro(ist.ruecklagen)} zurückgelegt
          </span>
        </p>
      )}
    </section>
  );
}
