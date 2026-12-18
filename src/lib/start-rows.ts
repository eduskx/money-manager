// The Start screen "Wirklich übrig" (Edu's pick, 2026-12-18): one hero
// number and one row per category plus the Rücklagen, each with what it
// takes from the month. Client-safe: no Prisma.

import { expectedSpend } from "@/lib/estimate";
import { entryStatus, openAmount, type YearMonth } from "@/lib/entry-match";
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
  entries: { label: string; amount: number; dueDay: number | null; paid: number }[];
};

export type StartRow = {
  id: string;
  kind: "fixed" | "estimate" | "reserve";
  name: string;
  emoji: string | null;
  /** What it takes from the month (positive). */
  amount: number;
  /** Shown with "≈": an estimate, not a fixed number. */
  approximate: boolean;
  detail: string;
  /** Part of the detail to show as a warning (overdue, over plan). */
  warning: string | null;
};

export type StartRowsInput = {
  columns: readonly StartRowColumn[];
  reserves: { plan: number; actual: number };
  /** Bank data exists: actuals count, estimates are projected. */
  active: boolean;
  month: YearMonth & { days: number; daysLeft: number | null };
  today: Date;
};


function estimateLabel(c: StartRowColumn): string {
  return c.estimateWeekly !== null ? `≈ ${formatEuroWhole(c.estimateWeekly)} / Woche` : `≈ ${formatEuroWhole(c.budgetLimit ?? 0)} / Monat`;
}

function fixedRow(c: StartRowColumn, input: StartRowsInput): StartRow {
  const base = { id: c.id, kind: "fixed" as const, name: c.name, emoji: c.emoji, approximate: false };
  if (!input.active) {
    const n = c.entries.length;
    return { ...base, amount: c.plan, detail: n === 1 ? "1 Eintrag" : `${n} Einträge`, warning: null };
  }
  const amount = Math.max(c.plan, c.actual);
  if (c.actual > c.plan + 0.005) {
    return { ...base, amount, detail: "", warning: `${formatEuro(c.actual - c.plan)} über Plan` };
  }
  const open = Math.round((c.plan - c.actual) * 100) / 100;
  const overdue = c.entries
    .filter((e) => entryStatus(e, e.paid, input.month, input.today) === "overdue" && openAmount(e, e.paid) > 0)
    .map((e) => e.label);
  if (open <= 0.005) return { ...base, amount, detail: "alles bezahlt", warning: null };
  return {
    ...base,
    amount,
    detail: `${formatEuro(open)} offen`,
    warning: overdue.length === 0 ? null : `${overdue.slice(0, 2).join(", ")}${overdue.length > 2 ? " …" : ""} überfällig`,
  };
}

function estimateRow(c: StartRowColumn, input: StartRowsInput): StartRow {
  const base = { id: c.id, kind: "estimate" as const, name: c.name, emoji: c.emoji, approximate: true };
  if (!input.active) return { ...base, amount: c.plan, detail: estimateLabel(c), warning: null };
  const expected = Math.max(expectedSpend(c, c.actual, input.month), c.actual);
  return {
    ...base,
    // Over at month end: then it is no estimate any more.
    approximate: input.month.daysLeft !== null,
    amount: expected,
    detail: `${estimateLabel(c)} · ${formatEuroWhole(c.actual)} bisher`,
    warning: null,
  };
}

function reserveRow({ plan, actual }: StartRowsInput["reserves"], active: boolean): StartRow {
  const base = { id: "ruecklagen", kind: "reserve" as const, name: "Rücklagen", emoji: null, approximate: false, warning: null };
  if (!active) return { ...base, amount: plan, detail: "laut Plan" };
  const detail =
    actual >= plan - 0.005 ? "überwiesen" : actual > 0 ? `${formatEuro(actual)} von ${formatEuro(plan)} überwiesen` : "noch nicht überwiesen";
  return { ...base, amount: Math.max(plan, actual), detail };
}

export function startRows(input: StartRowsInput): StartRow[] {
  const rows = input.columns.map((c) => (c.budgetLimit !== null ? estimateRow(c, input) : fixedRow(c, input)));
  if (input.reserves.plan > 0 || input.reserves.actual > 0) rows.push(reserveRow(input.reserves, input.active));
  return rows;
}

export type MoneyLeftBar = { fixed: number; estimates: number; reserves: number; free: number };

/** The hero bar: shares of the income, the rest free (0 when over). */
export function moneyLeftBar(rows: readonly StartRow[], income: number): MoneyLeftBar {
  const sum = (kind: StartRow["kind"]) => rows.filter((r) => r.kind === kind).reduce((s, r) => s + r.amount, 0);
  const fixed = sum("fixed");
  const estimates = sum("estimate");
  const reserves = sum("reserve");
  return { fixed, estimates, reserves, free: Math.max(Math.round((income - fixed - estimates - reserves) * 100) / 100, 0) };
}

/** Share of the income still free, whole percent; null without income or when over. */
export function freePercent(free: number, income: number): number | null {
  if (income <= 0 || free < 0) return null;
  return Math.round((free / income) * 100);
}
