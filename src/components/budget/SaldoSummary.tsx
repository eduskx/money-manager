import { formatEuro } from "@/lib/format";
import { cx } from "@/components/ui";

import type { BudgetSummary } from "./budget-summary";
import { CarryOutRow, type CarryOut } from "./CarryOutRow";

// Colors of the split bar, all derived from the color world's roles.
const SEGMENT_CLASS = {
  ausgaben: "bg-accent",
  ruecklagen: "bg-[color-mix(in_srgb,var(--accent)_45%,var(--surface))]",
  frei: "bg-sunken",
} as const;

/**
 * What is left, slim and without a filled tile (Budget variant B): the amount
 * and one bar that splits the income into Ausgaben, Rücklagen and what is
 * left. In a real month it is the same number as the Start hero; the
 * template shows the plan.
 */
export function SaldoSummary({
  summary,
  carryOut = null,
}: {
  summary: BudgetSummary;
  /** Real months with a next month: what carries over, tap to correct. */
  carryOut?: CarryOut | null;
}) {
  const { saldo, planOnly, over, split, account } = summary;
  const spoken = split
    .map((s) => `${s.label} ${formatEuro(s.amount)}`)
    .join(", ");

  return (
    <section aria-labelledby="saldo-heading" className="min-w-0 px-1">
      <h2 id="saldo-heading" className="text-[13px] text-muted">
        {planOnly
          ? over
            ? "Laut Plan zu viel verplant"
            : "Laut Plan übrig"
          : over
            ? "Über dem Budget"
            : "Übrig"}
      </h2>
      <p
        className={cx(
          "text-[clamp(2rem,9vw,2.5rem)] font-bold leading-tight tracking-tight tabular-nums",
          over && "text-warning",
        )}
      >
        {formatEuro(over ? -saldo : saldo)}
      </p>
      {account && (
        <p className="text-[13px] text-muted tabular-nums">
          Auf dem Konto {formatEuro(account.balance)} · noch offen{" "}
          {formatEuro(account.open)}
        </p>
      )}

      <div
        role="img"
        aria-label={`Aufteilung der Einnahmen${planOnly ? " laut Plan" : ""}: ${spoken}`}
        className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full"
      >
        {split.map((s) =>
          s.percent > 0 ? (
            <span
              key={s.key}
              className={cx("block h-full", SEGMENT_CLASS[s.key])}
              style={{ width: `${s.percent}%` }}
            />
          ) : null,
        )}
        {split.every((s) => s.percent === 0) && (
          <span className="block h-full flex-1 bg-sunken" />
        )}
      </div>
      <ul
        aria-hidden
        className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted tabular-nums"
      >
        {split.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span
              className={cx("h-2 w-2 rounded-[2px]", SEGMENT_CLASS[s.key])}
            />
            {s.label} {formatEuro(s.amount)}
          </li>
        ))}
      </ul>
      {carryOut && <CarryOutRow carryOut={carryOut} />}
    </section>
  );
}
