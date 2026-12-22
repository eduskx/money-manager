// The Start screen "Wirklich übrig" (Edu's pick, 2026-12-18): one hero
// number and one row per category plus the Rücklagen, each with what it
// takes from the month. Client-safe: no Prisma.

import { entryStatus, openAmount, type YearMonth } from "@/lib/entry-match";
import { openOfColumn, takenByColumn } from "@/lib/forecast";
import { formatEuro, formatEuroWhole } from "@/lib/format";

export type StartRowColumn = {
  id: string;
  name: string;
  emoji: string | null;
  budgetLimit: number | null;
  estimateWeekly: number | null;
  /** The column's plan (limit or sum of entries). */
  plan: number;
  actual: number;
  /** Weekly Richtwert, running month: what the weeks still ahead need. */
  reserved?: number;
  entries: {
    label: string;
    amount: number;
    dueDay: number | null;
    paid: number;
  }[];
};

export type StartRow = {
  id: string;
  kind: "fixed" | "estimate" | "reserve";
  name: string;
  emoji: string | null;
  /** What it takes from the month (positive). */
  amount: number;
  /** What of it still has to go out (plan − actual, never below 0). */
  open: number;
  /** Shown with "≈": an estimate, not a fixed number. */
  approximate: boolean;
  detail: string;
  /** Part of the detail to show as a warning (overdue, over plan). */
  warning: string | null;
};

export type StartRowsInput = {
  columns: readonly StartRowColumn[];
  reserves: { plan: number; actual: number };
  /** Bank data exists: actuals count where they are above the plan. */
  active: boolean;
  /**
   * The hero counts from the account balance (running month with bank
   * data): rows say what was spent of the plan, the open part stands right.
   */
  fromBalance?: boolean;
  month: YearMonth & { days: number; daysLeft: number | null };
  today: Date;
};

function estimateLabel(c: StartRowColumn): string {
  return c.estimateWeekly !== null
    ? `≈ ${formatEuroWhole(c.estimateWeekly)} / Woche`
    : `≈ ${formatEuroWhole(c.budgetLimit ?? 0)} / Monat`;
}

function fixedRow(c: StartRowColumn, input: StartRowsInput): StartRow {
  const base = {
    id: c.id,
    kind: "fixed" as const,
    name: c.name,
    emoji: c.emoji,
    approximate: false,
    open: openOfColumn(c),
  };
  if (!input.active) {
    const n = c.entries.length;
    return {
      ...base,
      amount: c.plan,
      detail: n === 1 ? "1 Eintrag" : `${n} Einträge`,
      warning: null,
    };
  }
  const amount = Math.max(c.plan, c.actual);
  if (c.actual > c.plan + 0.005) {
    return {
      ...base,
      amount,
      detail: "",
      warning: `${formatEuro(c.actual - c.plan)} über Plan`,
    };
  }
  const open = Math.round((c.plan - c.actual) * 100) / 100;
  const overdue = c.entries
    .filter(
      (e) =>
        entryStatus(e, e.paid, input.month, input.today) === "overdue" &&
        openAmount(e, e.paid) > 0,
    )
    .map((e) => e.label);
  if (open <= 0.005)
    return { ...base, amount, detail: "alles bezahlt", warning: null };
  return {
    ...base,
    amount,
    detail: input.fromBalance
      ? `${formatEuro(c.actual)} von ${formatEuro(c.plan)}`
      : `${formatEuro(open)} offen`,
    warning:
      overdue.length === 0
        ? null
        : `${overdue.slice(0, 2).join(", ")}${overdue.length > 2 ? " …" : ""} überfällig`,
  };
}

function estimateRow(c: StartRowColumn, input: StartRowsInput): StartRow {
  const base = {
    id: c.id,
    kind: "estimate" as const,
    name: c.name,
    emoji: c.emoji,
    approximate: true,
    open: openOfColumn(c),
  };
  if (!input.active)
    return { ...base, amount: c.plan, detail: estimateLabel(c), warning: null };
  // The Richtwert counts in full, no projection (Edu, 2026-12-19); spending
  // above it counts as it is, and then it is no estimate any more. A weekly
  // one keeps its coming weeks on top of what was spent (2026-12-22).
  return {
    ...base,
    approximate: openOfColumn(c) > 0,
    amount: takenByColumn(c),
    detail: `${estimateLabel(c)} · ${formatEuroWhole(c.actual)} bisher`,
    warning: null,
  };
}

function reserveRow(
  { plan, actual }: StartRowsInput["reserves"],
  active: boolean,
): StartRow {
  const base = {
    id: "ruecklagen",
    kind: "reserve" as const,
    name: "Rücklagen",
    emoji: null,
    approximate: false,
    warning: null,
    open: openOfColumn({ plan, actual }),
  };
  if (!active) return { ...base, amount: plan, detail: "laut Plan" };
  const detail =
    actual >= plan - 0.005
      ? "überwiesen"
      : actual > 0
        ? `${formatEuro(actual)} von ${formatEuro(plan)} überwiesen`
        : "noch nicht überwiesen";
  return { ...base, amount: Math.max(plan, actual), detail };
}

export function startRows(input: StartRowsInput): StartRow[] {
  const rows = input.columns.map((c) =>
    c.budgetLimit !== null ? estimateRow(c, input) : fixedRow(c, input),
  );
  if (input.reserves.plan > 0 || input.reserves.actual > 0)
    rows.push(reserveRow(input.reserves, input.active));
  return rows;
}

export type MoneyLeftBar = {
  fixed: number;
  estimates: number;
  reserves: number;
  free: number;
};

/** The hero bar: shares of the income, the rest free (0 when over). */
export function moneyLeftBar(
  rows: readonly StartRow[],
  income: number,
): MoneyLeftBar {
  const sum = (kind: StartRow["kind"]) =>
    rows.filter((r) => r.kind === kind).reduce((s, r) => s + r.amount, 0);
  const fixed = sum("fixed");
  const estimates = sum("estimate");
  const reserves = sum("reserve");
  return {
    fixed,
    estimates,
    reserves,
    free: Math.max(
      Math.round((income - fixed - estimates - reserves) * 100) / 100,
      0,
    ),
  };
}

/** Share of the income still free, whole percent; null without income or when over. */
export function freePercent(free: number, income: number): number | null {
  if (income <= 0 || free < 0) return null;
  return Math.round((free / income) * 100);
}

/**
 * The hero bar when the number comes from the account balance: what is on
 * the account (without next month's salary), split into what still goes out
 * per kind and what stays free (0 when the account does not cover it).
 */
export function balanceBar(
  rows: readonly StartRow[],
  available: number,
): MoneyLeftBar {
  const sum = (kind: StartRow["kind"]) =>
    rows.filter((r) => r.kind === kind).reduce((s, r) => s + r.open, 0);
  const fixed = sum("fixed");
  const estimates = sum("estimate");
  const reserves = sum("reserve");
  return {
    fixed,
    estimates,
    reserves,
    free: Math.max(
      Math.round((available - fixed - estimates - reserves) * 100) / 100,
      0,
    ),
  };
}
