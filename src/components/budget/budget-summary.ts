import {
  countedIncome,
  moneyLeft,
  type BalanceLeft,
  type IncomeEntry,
} from "@/lib/forecast";
import type { Totals } from "@/lib/month";

/** Actual amounts of a real month, from `loadMonthActuals`. */
export type SummaryActuals = {
  income: number;
  expenses: number;
  ruecklagen: number;
};

export type SplitSegment = {
  key: "ausgaben" | "ruecklagen" | "frei";
  label: string;
  amount: number;
  /** Width in percent of the bar (0–100). */
  percent: number;
};

export type BudgetSummary = {
  /**
   * What is left. Template: the plan rest. Real months: `moneyLeft`, the same
   * number as Start. Negative = more out than in.
   */
  saldo: number;
  /** The template: no actuals, so the number is the plan ("Laut Plan übrig"). */
  planOnly: boolean;
  over: boolean;
  /** Running month with bank data: the number comes from the account balance. */
  account: { balance: number; open: number } | null;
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

export { countedIncome, type IncomeEntry };

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * The numbers behind the slim Saldo block and the Einnahmen/Rücklagen tiles.
 *
 * Plan figures come from `totals` (income already includes the carry-over).
 * Actuals only exist for real months; then the Saldo and its bar are
 * `moneyLeft` (per category the larger of plan and actual), the same as the
 * Start hero (Edu, 2026-12-19). The carry-over is no transaction, so it is
 * added to the actual income. `columns` = plan and actual per category;
 * without it the expenses count as one block.
 */
export function budgetSummary(
  totals: Totals,
  carry: number | null,
  actuals: SummaryActuals | null,
  incomeEntries: readonly IncomeEntry[] = [],
  columns?: readonly { plan: number; actual: number }[],
  account: BalanceLeft | null = null,
): BudgetSummary {
  const left = actuals
    ? moneyLeft({
        carry: carry ?? 0,
        incomeEntries,
        actualIncome: actuals.income,
        columns: columns ?? [
          { plan: totals.ausgaben, actual: actuals.expenses },
        ],
        planRuecklagen: totals.ruecklagen,
        actualRuecklagen: actuals.ruecklagen,
      })
    : {
        income: totals.income,
        expenses: totals.ausgaben,
        ruecklagen: totals.ruecklagen,
        free: totals.restbetrag,
      };
  // The running month with a bank balance: the same number as the Start hero.
  const saldo = actuals && account ? account.free : left.free;
  const over = saldo < 0;
  const free = Math.max(0, saldo);
  // When more goes out than comes in, the bar shows the parts against each
  // other instead (frei is 0 then).
  const base = over ? left.expenses + left.ruecklagen : left.income;
  const pct = (amount: number) =>
    base > 0 ? (Math.max(0, amount) / base) * 100 : 0;

  const split: SplitSegment[] = [
    {
      key: "ausgaben",
      label: "Ausgaben",
      amount: left.expenses,
      percent: pct(left.expenses),
    },
    {
      key: "ruecklagen",
      label: "Rücklagen",
      amount: left.ruecklagen,
      percent: pct(left.ruecklagen),
    },
    { key: "frei", label: "übrig", amount: free, percent: pct(free) },
  ];

  if (!actuals)
    return { saldo, planOnly: true, over, split, account: null, ist: null };

  const { missing } = countedIncome(incomeEntries, actuals.income);
  return {
    saldo,
    planOnly: false,
    over,
    split,
    account: account ? { balance: account.balance, open: account.open } : null,
    ist: {
      income: left.income,
      incomeReceived: round((carry ?? 0) + actuals.income),
      incomeMissing: missing,
      ruecklagen: actuals.ruecklagen,
      expenses: actuals.expenses,
    },
  };
}
