// Automatic categorization without rules: where does a transaction belong
// according to the household's own plan? Client-safe: no Prisma.
//
// Runs after the rules (src/lib/transactions.ts → autoCategorize). Only
// confident matches count; everything else stays in the inbox. A match is
// never turned into a rule: the plan can be wrong about one booking, a rule
// would repeat the mistake every month.

import { normalizeMerchant, type AssignSection, type RuleTarget } from "@/lib/transaction-rules";

/** A plan entry of the transaction's month, with its column name. */
export type PlanEntry = {
  label: string;
  /** Planned amount, positive. */
  amount: number;
  section: AssignSection;
  /** Set for EXPENSE entries. */
  columnName: string | null;
  /** The sender the entry learned (entry-links.ts, or linked by hand). */
  matchKey?: string | null;
};

export type MatchInput = {
  counterparty: string | null;
  purpose: string | null;
  /** Signed: negative = money out. */
  amount: number;
  /** merchantKey() of the transaction, if any. */
  key?: string | null;
};

/** Amount matches below this are too common (coffee, 9,99 € anything). */
export const MIN_AMOUNT_MATCH = 10;
/** Income amounts vary a little (salary): ±10 % of a planned income. */
const INCOME_TOLERANCE = 0.1;
/** Only big incomes are matched by amount (salary, not a 20 € refund). */
const MIN_INCOME_MATCH = 300;
/** Shorter label words must match a whole word; longer ones a word start. */
const MIN_PREFIX_LENGTH = 5;

function words(text: string | null): string[] {
  return normalizeMerchant(text ?? "", Infinity)?.split(" ") ?? [];
}

/**
 * Does the plan entry's label appear in the transaction text? "Miete" in
 * "Miete Dezember", "Strom" in "Stromabschlag", "Netflix" in "NETFLIX.COM".
 * Every significant label word must be found.
 */
export function labelMatches(label: string, text: string[]): boolean {
  const wanted = words(label);
  if (wanted.length === 0) return false;
  return wanted.every((w) =>
    text.some((t) => t === w || (w.length >= MIN_PREFIX_LENGTH && t.startsWith(w))),
  );
}

function targetOf(entry: PlanEntry): RuleTarget | null {
  if (entry.section === "EXPENSE") {
    return entry.columnName ? { ignore: false, section: "EXPENSE", columnName: entry.columnName } : null;
  }
  return { ignore: false, section: entry.section };
}

function sameTarget(a: RuleTarget, b: RuleTarget): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The one target all candidates agree on, or null (none or ambiguous). */
function unique(entries: PlanEntry[]): RuleTarget | null {
  const targets = entries.map(targetOf).filter((t): t is RuleTarget => t !== null);
  if (targets.length === 0) return null;
  return targets.every((t) => sameTarget(t, targets[0])) ? targets[0] : null;
}

const cents = (n: number) => Math.round(Math.abs(n) * 100);

/**
 * Where the plan puts this transaction, or null when it is not sure.
 *
 * An entry that learned this sender comes first (a salary from "Muster
 * GmbH" that says neither "Gehalt" nor the planned amount). Then money out: an EXPENSE or RUECKLAGE entry whose label appears in the
 * counterparty or purpose, else the only entry with exactly this amount
 * (from 10 €; several entries are fine if they share the column). Money in: an INCOME entry by label, else the only planned
 * income within ±10 % (from 300 €). Two entries in different places → null.
 */
export function matchPlan(tx: MatchInput, entries: readonly PlanEntry[]): RuleTarget | null {
  if (tx.amount === 0) return null;
  const incoming = tx.amount > 0;
  const pool = entries.filter((e) => (incoming ? e.section === "INCOME" : e.section !== "INCOME"));
  if (pool.length === 0) return null;

  if (tx.key) {
    const byKey = pool.filter((e) => e.matchKey === tx.key);
    if (byKey.length > 0) return unique(byKey);
  }

  const text = [...words(tx.counterparty), ...words(tx.purpose)];
  const byLabel = pool.filter((e) => labelMatches(e.label, text));
  if (byLabel.length > 0) return unique(byLabel);

  if (incoming) {
    if (tx.amount < MIN_INCOME_MATCH) return null;
    const near = pool.filter(
      (e) => e.amount > 0 && Math.abs(e.amount - tx.amount) <= e.amount * INCOME_TOLERANCE,
    );
    return near.length === 1 ? targetOf(near[0]) : null;
  }

  if (Math.abs(tx.amount) < MIN_AMOUNT_MATCH) return null;
  const exact = pool.filter((e) => cents(e.amount) === cents(tx.amount));
  return unique(exact);
}

/** First day of the household's first budget month, or null without months. */
export function planStart(months: readonly { year: number; month: number }[]): Date | null {
  if (months.length === 0) return null;
  const first = months.reduce((a, b) => (a.year * 12 + a.month <= b.year * 12 + b.month ? a : b));
  return new Date(Date.UTC(first.year, first.month - 1, 1));
}
