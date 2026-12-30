// What is left of a real month: the ONE calculation behind the hero of the
// Monat tab and what the running month passes on to the next one (month-chain.ts).

import { cache } from "react";

import { loadBalanceBasis, type BalanceBasis } from "@/lib/balance-left-db";
import { balanceLeft, moneyLeft, openOfColumn, type BalanceLeft, type MoneyLeft } from "@/lib/forecast";
import { columnPlan, loadMonthView, totalsOfView, type ColumnView, type MonthView } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { hasTransactions, loadMonthActuals, type MonthActuals } from "@/lib/transactions";
import type { WeekPlan } from "@/lib/week-plan";
import { loadWeekPlans } from "@/lib/week-plan-db";

export type MonthMoney = {
  view: MonthView;
  actuals: MonthActuals;
  /** The household has bookings: actuals mean something. */
  active: boolean;
  /** Running month with a bank balance: counted from the account. */
  basis: BalanceBasis | null;
  /** Weekly Richtwerte of the running month: their coming weeks stay set aside. */
  weekPlans: Record<string, WeekPlan>;
};

/**
 * Everything `leftOfMonth` needs. Cached per request: the page and the chain
 * ask for the same month. `today` = YYYY-MM-DD in Berlin. Callers pass a month
 * of a household they have verified.
 */
export const loadMonthMoney = cache(
  async (householdId: string, monthId: string, year: number, month: number, today: string): Promise<MonthMoney> => {
    const running = today.slice(0, 7) === `${year}-${String(month).padStart(2, "0")}`;
    const [view, actuals, active, basis, weekPlans] = await Promise.all([
      loadMonthView(monthId),
      loadMonthActuals(monthId),
      hasTransactions(householdId),
      running ? loadBalanceBasis(prisma, householdId, { year, month }) : null,
      running ? loadWeekPlans(prisma, monthId, { year, month }, today) : {},
    ]);
    // Without bookings nothing says what a week has already cost.
    return { view, actuals, active, basis: active ? basis : null, weekPlans: active ? weekPlans : {} };
  },
);

export type MonthLeft = {
  columns: (ColumnView & { plan: number; actual: number; reserved?: number })[];
  left: MoneyLeft;
  /** Set when the month counts from the account balance. */
  account: BalanceLeft | null;
  /** "Wirklich übrig": from the account, else carry + income − spending. */
  free: number;
  /** Richtwerte with money still set aside: unspent, it carries over too. */
  unspent: { id: string; name: string; amount: number }[];
  /** What the running month passes on: `free` plus everything `unspent`. */
  passesOn: number;
};

/**
 * What is left of a month with bookings, given the carry into it.
 *
 * The next month gets more than `free` (Edu, 2026-12-30): money a Richtwert
 * still reserves stays on the account unless it is spent. Open entries with
 * fixed amounts and Rücklagen do go out, so they never carry over.
 */
export function leftOfMonth({ view, actuals, basis, weekPlans }: MonthMoney, carry: number): MonthLeft {
  const columns = view.columns.map((c) => ({
    ...c,
    plan: columnPlan(c),
    actual: actuals.byColumn[c.id] ?? 0,
    reserved: weekPlans[c.id]?.reserved,
  }));
  const reserves = { planRuecklagen: totalsOfView(view).ruecklagen, actualRuecklagen: actuals.ruecklagen };
  const left = moneyLeft({ carry, incomeEntries: view.income, actualIncome: actuals.income, columns, ...reserves });
  const account = basis ? balanceLeft({ balance: basis.balance, held: basis.held, columns, ...reserves }) : null;
  const free = account ? account.free : left.free;
  const unspent = columns
    .filter((c) => c.budgetLimit !== null)
    .map((c) => ({ id: c.id, name: c.name, amount: openOfColumn(c) }))
    .filter((c) => c.amount > 0);
  const passesOn = Math.round(unspent.reduce((sum, c) => sum + c.amount, free) * 100) / 100;
  return { columns, left, account, free, unspent, passesOn };
}
