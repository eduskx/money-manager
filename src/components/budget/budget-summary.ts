import type { Totals } from "@/lib/month";

/** Actual amounts of a real month, from `loadMonthActuals`. */
export type SummaryActuals = { income: number; expenses: number; ruecklagen: number };

export type SplitSegment = {
  key: "ausgaben" | "ruecklagen" | "frei";
  label: string;
  amount: number;
  /** Width in percent of the bar (0–100). */
  percent: number;
};

export type BudgetSummary = {
  /** Planned Saldo (what stays free by plan). Negative = planned more than income. */
  saldo: number;
  over: boolean;
  /** Ausgaben · Rücklagen · frei as one bar, each a share of the income. */
  split: SplitSegment[];
  /** Real months only; `null` for the template, which has no actuals. */
  ist: {
    /** Carry-over plus income received so far (the plan income includes the carry too). */
    income: number;
    ruecklagen: number;
    expenses: number;
    /** What is really left so far: income − expenses − Rücklagen. */
    saldo: number;
  } | null;
};

/**
 * The numbers behind the slim Saldo block and the Einnahmen/Rücklagen tiles.
 *
 * Plan figures come from `totals` (income already includes the carry-over).
 * Actuals only exist for real months. The carry-over is no transaction, so it
 * is added to the actual income: otherwise plan and actual income would differ
 * by the carry for no reason.
 */
export function budgetSummary(
  totals: Totals,
  carry: number | null,
  actuals: SummaryActuals | null,
): BudgetSummary {
  const saldo = totals.restbetrag;
  const over = saldo < 0;
  const free = Math.max(0, saldo);
  // When the plan exceeds the income, the bar shows the planned parts against
  // each other instead (frei is 0 then).
  const base = over ? totals.ausgaben + totals.ruecklagen : totals.income;
  const pct = (amount: number) => (base > 0 ? (Math.max(0, amount) / base) * 100 : 0);

  const split: SplitSegment[] = [
    { key: "ausgaben", label: "Ausgaben", amount: totals.ausgaben, percent: pct(totals.ausgaben) },
    { key: "ruecklagen", label: "Rücklagen", amount: totals.ruecklagen, percent: pct(totals.ruecklagen) },
    { key: "frei", label: "frei", amount: free, percent: pct(free) },
  ];

  if (!actuals) return { saldo, over, split, ist: null };

  const income = (carry ?? 0) + actuals.income;
  return {
    saldo,
    over,
    split,
    ist: {
      income,
      ruecklagen: actuals.ruecklagen,
      expenses: actuals.expenses,
      saldo: income - actuals.expenses - actuals.ruecklagen,
    },
  };
}
