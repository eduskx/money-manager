// Subscription and contract detection ("Abos & Verträge", pure).
//
// A subscription is the same merchant charging a similar amount at a steady
// rhythm: monthly (three bookings in a row, 24–38 days apart) or yearly
// (two bookings 340–390 days apart). Nothing is stored: the list is derived
// from the transactions each time, so it follows new bookings by itself.

export type Cadence = "monthly" | "yearly";

export type Charge = {
  /** Merchant key (see merchantKey), the grouping. */
  key: string;
  /** Display name of the merchant. */
  name: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Money out, positive, in cents. */
  cents: number;
};

export type Subscription = {
  key: string;
  name: string;
  cadence: Cadence;
  /** Latest charge, cents. */
  cents: number;
  /** Cost per month in cents (a yearly charge / 12, rounded). */
  monthlyCents: number;
  /** First charge of the current run, `YYYY-MM-DD`. */
  since: string;
  /** Expected next charge, `YYYY-MM-DD`. */
  next: string;
  /** Charges in the run. */
  count: number;
  /** Latest price change inside the run, if any. */
  change: { deltaCents: number; since: string } | null;
};

const RULES: Record<Cadence, { minGap: number; maxGap: number; minCount: number; staleAfter: number; tolerance: number }> = {
  monthly: { minGap: 24, maxGap: 38, minCount: 3, staleAfter: 45, tolerance: 0.2 },
  yearly: { minGap: 340, maxGap: 390, minCount: 2, staleAfter: 400, tolerance: 0.25 },
};

const DAY_MS = 86_400_000;

function toTime(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`);
}

function daysBetween(a: string, b: string): number {
  return Math.round((toTime(b) - toTime(a)) / DAY_MS);
}

/** Similar amount: within 1 € or the cadence's share, whichever is larger. */
function similar(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= Math.max(100, Math.round(Math.max(a, b) * tolerance));
}

/** `iso` plus whole months, the day clamped to the target month's length. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The newest charges that follow the rhythm without a break, oldest first. */
function trailingRun(charges: readonly Charge[], cadence: Cadence): Charge[] {
  const { minGap, maxGap, tolerance } = RULES[cadence];
  const run = [charges[charges.length - 1]];
  for (let i = charges.length - 2; i >= 0; i--) {
    const newer = run[0];
    const gap = daysBetween(charges[i].date, newer.date);
    if (gap < minGap || gap > maxGap || !similar(charges[i].cents, newer.cents, tolerance)) break;
    run.unshift(charges[i]);
  }
  return run;
}

function detect(charges: readonly Charge[], cadence: Cadence, today: string): Subscription | null {
  const rule = RULES[cadence];
  const run = trailingRun(charges, cadence);
  if (run.length < rule.minCount) return null;
  const last = run[run.length - 1];
  if (daysBetween(last.date, today) > rule.staleAfter) return null;

  let change: Subscription["change"] = null;
  for (let i = run.length - 1; i > 0; i--) {
    if (run[i - 1].cents !== last.cents) {
      // The first charge at the latest price.
      change = { deltaCents: last.cents - run[i - 1].cents, since: run[i].date };
      break;
    }
  }
  return {
    key: last.key,
    name: last.name,
    cadence,
    cents: last.cents,
    monthlyCents: cadence === "monthly" ? last.cents : Math.round(last.cents / 12),
    since: run[0].date,
    next: addMonths(last.date, cadence === "monthly" ? 1 : 12),
    count: run.length,
    change,
  };
}

/**
 * Finds the running subscriptions among charges (any order). A merchant
 * whose newest charges follow neither rhythm, or that stopped charging, is
 * left out. Sorted by cost per month, highest first.
 */
export function detectSubscriptions(charges: readonly Charge[], today: string): Subscription[] {
  const byKey = new Map<string, Charge[]>();
  for (const c of charges) {
    if (c.cents <= 0) continue;
    const list = byKey.get(c.key) ?? [];
    list.push(c);
    byKey.set(c.key, list);
  }
  const found: Subscription[] = [];
  for (const list of byKey.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const sub = detect(list, "monthly", today) ?? detect(list, "yearly", today);
    if (sub) found.push(sub);
  }
  return found.sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name, "de"));
}

/** Sum per month and per year of the found subscriptions, cents. */
export function subscriptionTotals(subs: readonly Subscription[]): { monthly: number; yearly: number } {
  const yearly = subs.reduce((s, x) => s + (x.cadence === "monthly" ? x.cents * 12 : x.cents), 0);
  const monthly = subs.reduce((s, x) => s + x.monthlyCents, 0);
  return { monthly, yearly };
}
