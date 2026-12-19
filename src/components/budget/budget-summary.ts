import { openAmount } from "@/lib/entry-match";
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
  /** What stays by plan ("Laut Plan übrig"). Negative = planned more than income. */
  saldo: number;
  over: boolean;
  /** Ausgaben · Rücklagen · frei as one bar, each a share of the income. */
  split: SplitSegment[];
  /** Real months only; `null` for the template, which has no actuals. */
  ist: {
    /**
     * Carry-over plus the income that counts this month: what came in, plus
     * every planned income entry that is still missing with its open amount.
     */
    income: number;
    /** Carry-over plus the income that really came in so far. */
    incomeReceived: number;
    /** Planned income that has not come in yet (0 = everything is there). */
    incomeMissing: number;
    ruecklagen: number;
    expenses: number;
  } | null;
};

/** An income entry as far as counting it needs: planned amount and linked money. */
export type IncomeEntry = { amount: number; paid: number };

/**
 * Income that counts in a real month (Edu, 2026-12-19): planned income is the
 * base of the month and counts before the money arrives. Per entry the larger
 * of plan and actual counts, so a side income that came in early never hides
 * a salary still missing. Money in without a plan entry counts as it is.
 *
 * `actualIncome` = all assigned money in (linked or not). Adding the open
 * amount of each entry gives Σ max(plan, paid) + unlinked income.
 */
export function countedIncome(
  entries: readonly IncomeEntry[],
  actualIncome: number,
): { counted: number; missing: number } {
  const missing = entries.reduce((sum, e) => sum + openAmount(e, e.paid), 0);
  return { counted: round(actualIncome + missing), missing: round(missing) };
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * The numbers behind the slim Saldo block and the Einnahmen/Rücklagen tiles.
 *
 * Plan figures come from `totals` (income already includes the carry-over).
 * Actuals only exist for real months. The carry-over is no transaction, so it
 * is added to the actual income: otherwise plan and actual income would differ
 * by the carry for no reason. Income counts via `countedIncome`.
 */
export function budgetSummary(
  totals: Totals,
  carry: number | null,
  actuals: SummaryActuals | null,
  incomeEntries: readonly IncomeEntry[] = [],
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
    { key: "frei", label: "übrig", amount: free, percent: pct(free) },
  ];

  if (!actuals) return { saldo, over, split, ist: null };

  const { counted, missing } = countedIncome(incomeEntries, actuals.income);
  return {
    saldo,
    over,
    split,
    ist: {
      income: round((carry ?? 0) + counted),
      incomeReceived: round((carry ?? 0) + actuals.income),
      incomeMissing: missing,
      ruecklagen: actuals.ruecklagen,
      expenses: actuals.expenses,
    },
  };
}
