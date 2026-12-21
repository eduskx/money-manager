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
  /**
   * Set when the charge pays rent or an installment (P6, Edu 2026-12-21):
   * such a merchant never counts as a subscription.
   */
  excluded?: ExcludeReason;
};

export type ExcludeReason = "rent" | "installment";

export type Subscription = {
  /** Merchant key; for an own subscription `own:<id>`. */
  key: string;
  /** Detected from bookings, or added by the user. */
  source: "detected" | "own";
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
  /** The newest charges of the run, newest first (at most 3; none when own). */
  recent: { date: string; cents: number }[];
};

const RULES: Record<Cadence, { minGap: number; maxGap: number; minCount: number; staleAfter: number; tolerance: number }> = {
  monthly: { minGap: 24, maxGap: 38, minCount: 3, staleAfter: 45, tolerance: 0.2 },
  yearly: { minGap: 340, maxGap: 390, minCount: 2, staleAfter: 400, tolerance: 0.25 },
};

const DAY_MS = 86_400_000;

function toTime(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`);
}

/** Whole days from `a` to `b` (both `YYYY-MM-DD`). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toTime(b) - toTime(a)) / DAY_MS);
}

/** Similar amount (cents): within 1 € or the cadence's share, whichever is larger. */
export function similarAmount(a: number, b: number, tolerance: number = RULES.monthly.tolerance): boolean {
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
    if (gap < minGap || gap > maxGap || !similarAmount(charges[i].cents, newer.cents, tolerance)) break;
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
    source: "detected",
    name: last.name,
    cadence,
    cents: last.cents,
    monthlyCents: cadence === "monthly" ? last.cents : Math.round(last.cents / 12),
    since: run[0].date,
    next: addMonths(last.date, cadence === "monthly" ? 1 : 12),
    count: run.length,
    change,
    recent: run
      .slice(-3)
      .reverse()
      .map((c) => ({ date: c.date, cents: c.cents })),
  };
}

/**
 * Finds the running subscriptions among charges (any order). A merchant
 * whose newest charges follow neither rhythm, or that stopped charging, is
 * left out. Sorted by cost per month, highest first.
 */
export function detectSubscriptions(charges: readonly Charge[], today: string): Subscription[] {
  const byKey = new Map<string, Charge[]>();
  const excluded = new Set(charges.filter((c) => c.excluded).map((c) => c.key));
  for (const c of charges) {
    if (c.cents <= 0 || excluded.has(c.key)) continue;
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

/** Merchants left out because they pay rent or an installment, by name. */
export function excludedMerchants(charges: readonly Charge[]): { key: string; name: string; reason: ExcludeReason }[] {
  const byKey = new Map<string, { key: string; name: string; reason: ExcludeReason }>();
  for (const c of charges) {
    if (!c.excluded) continue;
    const known = byKey.get(c.key);
    // Rent wins: "Miete" reads clearer than "Rate" when both show up.
    if (!known || (known.reason === "installment" && c.excluded === "rent")) {
      byKey.set(c.key, { key: c.key, name: c.name, reason: c.excluded });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

const RENT = /(?:^|[^a-zäöüß])(?:kalt|warm|wohnungs|nettokalt)?miete(?:[^a-zäöüß]|$)/i;

/** Whether a purpose or entry label names rent ("Miete", "Kaltmiete Dez"). */
export function isRentText(text: string | null | undefined): boolean {
  return !!text && RENT.test(text);
}

/** A subscription the user added by hand. */
export type OwnSubscription = {
  id: string;
  name: string;
  cadence: Cadence;
  cents: number;
  /** A charge date the rhythm runs from, `YYYY-MM-DD`. */
  anchor: string;
  /** Merchant key when added from a booking, so the detected one replaces it. */
  merchantKey: string | null;
};

/** The first date on the rhythm from `anchor` that is today or later. */
export function nextOnRhythm(anchor: string, cadence: Cadence, today: string): string {
  const step = cadence === "monthly" ? 1 : 12;
  if (anchor >= today) return anchor;
  const [ay, am] = anchor.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  // Jump close to today, then step; addMonths clamps from the anchor each time.
  let n = Math.max(0, Math.floor(((ty - ay) * 12 + (tm - am)) / step) - 1);
  let next = addMonths(anchor, n * step);
  while (next < today) next = addMonths(anchor, ++n * step);
  return next;
}

function normalize(name: string): string {
  return name.toLocaleLowerCase("de").replace(/[^a-z0-9äöüß]+/g, " ").trim();
}

export type SubscriptionList = {
  /** What counts, sorted by cost per month. */
  shown: Subscription[];
  /** Detected ones the user marked "Kein Abo". */
  hidden: Subscription[];
  /** Merchants left out as rent or installment. */
  excluded: { key: string; name: string; reason: ExcludeReason }[];
};

/**
 * Applies the household's choices to the detected list: "Kein Abo" hides a
 * detected merchant, own subscriptions join it. An own one that the bookings
 * now show (same merchant key, or the same name) gives way to the detected
 * one, which knows the real amount and date.
 */
export function applySubscriptionChoices(
  detected: readonly Subscription[],
  own: readonly OwnSubscription[],
  hiddenKeys: ReadonlySet<string>,
  today: string,
  excluded: SubscriptionList["excluded"] = [],
): SubscriptionList {
  const shown = detected.filter((s) => !hiddenKeys.has(s.key));
  const hidden = detected.filter((s) => hiddenKeys.has(s.key));
  const keys = new Set(detected.map((s) => s.key));
  const names = new Set(detected.map((s) => normalize(s.name)));
  for (const o of own) {
    if ((o.merchantKey && keys.has(o.merchantKey)) || names.has(normalize(o.name))) continue;
    shown.push({
      key: `own:${o.id}`,
      source: "own",
      name: o.name,
      cadence: o.cadence,
      cents: o.cents,
      monthlyCents: o.cadence === "monthly" ? o.cents : Math.round(o.cents / 12),
      since: o.anchor,
      next: nextOnRhythm(o.anchor, o.cadence, today),
      count: 0,
      change: null,
      recent: [],
    });
  }
  shown.sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name, "de"));
  return { shown, hidden, excluded };
}

/** Sum per month and per year of the found subscriptions, cents. */
export function subscriptionTotals(subs: readonly Subscription[]): { monthly: number; yearly: number } {
  const yearly = subs.reduce((s, x) => s + (x.cadence === "monthly" ? x.cents * 12 : x.cents), 0);
  const monthly = subs.reduce((s, x) => s + x.monthlyCents, 0);
  return { monthly, yearly };
}
