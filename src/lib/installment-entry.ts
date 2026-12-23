// How a Rate (InstallmentPlan) becomes an entry of a month. Shared by the
// copy into new months (month.ts) and the sync (installment-plans.ts).

import type { InstallmentPlan } from "@prisma/client";

import { findColumnByName } from "@/lib/transaction-rules";

type Column = { id: string; name: string; fixed: boolean; budgetLimit: unknown };

/** The category of a Rate in one month; null when it is missing or has a Richtwert (entries don't count there). */
export function planColumn<C extends Column>(columns: C[], plan: Pick<InstallmentPlan, "columnName" | "fixed">): C | null {
  const column = plan.fixed ? columns.find((c) => c.fixed) : findColumnByName(columns, plan.columnName);
  return column && column.budgetLimit === null ? column : null;
}

/** The fields of an entry that come from its Rate. */
export function planEntryData(plan: InstallmentPlan) {
  return {
    label: plan.label,
    amount: plan.amount,
    formula: null,
    dueDay: plan.dueDay,
    repeatMonths: null,
    dueMonth: null,
    installmentCount: plan.count,
    installmentFromYear: plan.fromYear,
    installmentFromMonth: plan.fromMonth,
    installmentId: plan.id,
    matchKey: plan.matchKey,
  };
}
