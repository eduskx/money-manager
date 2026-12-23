// Spending history ("Verlauf", Edu 2026-12-18): what each category cost in
// the last months or weeks, where it runs above its own average, and which
// merchants take the money. Pure: the DB side is analytics-db.ts.
//
// Months follow the month a booking COUNTS for (like the budget: rent paid
// on 30.12 for January is January). Weeks follow the booking day (Monday
// weeks, like the Richtwerte).

import { AVERAGE_DAYS_IN_MONTH, weekStart } from "@/lib/estimate";
import { formatEuroWhole } from "@/lib/format";

/**
 * Time ranges the view offers, short to long (Edu, 2026-12-23: one filter
 * instead of a "Wochen | Monate" switch plus a month filter). Each shows one
 * bar per week or month, the running or selected one last.
 */
export const HISTORY_RANGES = ["4w", "8w", "3m", "6m", "12m"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];
/** Shown when no range is chosen. */
export const DEFAULT_RANGE: HistoryRange = "6m";

type RangeSpec = { unit: "week" | "month"; count: number };
const RANGE_SPECS: Record<HistoryRange, RangeSpec> = {
  "4w": { unit: "week", count: 4 },
  "8w": { unit: "week", count: 8 },
  "3m": { unit: "month", count: 3 },
  "6m": { unit: "month", count: 6 },
  "12m": { unit: "month", count: 12 },
};
/** The longest ranges: what the DB side loads. */
export const HISTORY_MONTHS = 12;
export const HISTORY_WEEKS = 8;
/** Weeks before the running one that its average looks at, at most. */
const AVERAGE_WEEKS = 4;

export const isWeekRange = (range: HistoryRange) => RANGE_SPECS[range].unit === "week";

/** "4 Wochen", "6 Monate". */
export function rangeLabel(range: HistoryRange): string {
  const { unit, count } = RANGE_SPECS[range];
  return `${count} ${unit === "week" ? "Wochen" : "Monate"}`;
}

/**
 * Earlier periods the average compares with: every earlier month of the
 * range (Edu, 2026-12-21), in weeks the shown ones, at most 4.
 */
export function averageCount(range: HistoryRange): number {
  const { unit, count } = RANGE_SPECS[range];
  return unit === "week" ? Math.min(AVERAGE_WEEKS, count - 1) : count - 1;
}
/** Top merchants listed in the overview. */
const TOP_MERCHANTS = 5;
/** Merchants listed for one category. */
const CATEGORY_MERCHANTS = 8;
/** A category is highlighted from this far above its average … */
const HIGHLIGHT_PERCENT = 15;
/** … and only when that is real money. */
const HIGHLIGHT_EUROS = 20;

/** One expense booking. `amount` > 0 = money out (refunds are negative). */
export type SpendRow = {
  /** Booking day, `YYYY-MM-DD`. */
  date: string;
  /** The budget month it counts for. */
  year: number;
  month: number;
  /** Category name as stored on the column. */
  category: string;
  amount: number;
  /** Merchant to show (PayPal's real merchant), null if unknown. */
  merchant: string | null;
  /** Grouping key of the merchant (`merchantKey`), null if unknown. */
  merchantKey: string | null;
  /** Key of the merchant's own page (`merchantNameKey`), null if unknown. */
  merchantPage: string | null;
  /** Sits in the locked Fixkosten category: left out of the top merchants. */
  fixed: boolean;
};

/** A category of the plan, for order, emoji and Richtwert. */
export type CategoryInfo = {
  name: string;
  emoji: string | null;
  /** Richtwert per month (`budgetLimit`), null for "Feste Beträge". */
  monthlyEstimate: number | null;
  /** Richtwert per week when it was typed per week. */
  weeklyEstimate: number | null;
};

export type Period = { key: string; label: string; running: boolean };

export type CategoryAmount = { name: string; amount: number };

export type MerchantShare = {
  name: string;
  /** Key of the merchant's own page, null when it has none. */
  page: string | null;
  amount: number;
  /** Share of the total it is listed against, 0..100 whole. */
  share: number;
  /** What was spent there per category, most first (overview only). */
  categories?: CategoryAmount[];
  /** Average per period (category page only). */
  perPeriod?: number;
};

export type CategoryTrend = {
  key: string;
  name: string;
  emoji: string | null;
  /** A Richtwert category (default icon ≈), else fixed amounts (🏷️). */
  estimate: boolean;
  amount: number;
  average: number | null;
  /** vs. the average; in a running period only once it is already above. */
  changePercent: number | null;
  values: number[];
};

export type Highlight = {
  key: string;
  name: string;
  emoji: string | null;
  estimate: boolean;
  amount: number;
  average: number;
  percent: number;
  merchants: string[];
};

export type Overview = {
  periods: Period[];
  /** Spending per category and period, in plan order. */
  stacks: { key: string; name: string; values: number[] }[];
  totals: number[];
  selected: { total: number; running: boolean; label: string };
  average: number | null;
  changePercent: number | null;
  categories: CategoryTrend[];
  highlight: Highlight | null;
  merchants: MerchantShare[];
};

export type CategoryDetail = {
  name: string;
  emoji: string | null;
  /** A Richtwert category (default icon ≈), else fixed amounts (🏷️). */
  isEstimate: boolean;
  periods: Period[];
  values: number[];
  /** Average of the complete periods since the category's first booking. */
  average: number | null;
  /** Richtwert per period, null for "Feste Beträge". */
  estimate: number | null;
  total: number;
  merchants: MerchantShare[];
};

const MONTH_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

const round2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, "0");
export const categoryKey = (name: string) => name.trim().toLowerCase();

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO 8601 week number of a `YYYY-MM-DD` day. */
export function isoWeek(date: string): number {
  // The week belongs to the year of its Thursday; week 1 holds 4 January.
  const thursday = new Date(`${date}T00:00:00Z`);
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - jan1) / 86_400_000 / 7) + 1;
}

/**
 * The periods of a view, oldest first. Months end at `selected` (never
 * after today's month), weeks end at the running week.
 */
export function periodsOf(
  today: string,
  selected: { year: number; month: number },
  range: HistoryRange = DEFAULT_RANGE,
): Period[] {
  const { unit, count } = RANGE_SPECS[range];
  if (unit === "week") {
    const current = weekStart(today);
    return Array.from({ length: count }, (_, i) => {
      const start = addDays(current, -7 * (count - 1 - i));
      return { key: start, label: String(isoWeek(start)), running: start === current };
    });
  }
  const [ty, tm] = today.split("-").map(Number);
  const last =
    selected.year * 12 + selected.month > ty * 12 + tm ? { year: ty, month: tm } : selected;
  return Array.from({ length: count }, (_, i) => {
    const index = last.year * 12 + (last.month - 1) - (count - 1 - i);
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    return {
      key: `${year}-${pad(month)}`,
      label: MONTH_SHORT[month - 1],
      running: year === ty && month === tm,
    };
  });
}

/** The period a booking falls into. */
export function periodKey(range: HistoryRange, row: SpendRow): string {
  return isWeekRange(range) ? weekStart(row.date) : `${row.year}-${pad(row.month)}`;
}

/**
 * Average of the periods before the last one, at most `count` of them and
 * none before `firstIndex` (a category started in October is not averaged
 * over July). Null without any such period.
 */
function averageBefore(values: number[], firstIndex: number, count: number): number | null {
  const last = values.length - 1;
  const from = Math.max(firstIndex, last - count);
  if (from >= last) return null;
  const slice = values.slice(from, last);
  return round2(slice.reduce((s, v) => s + v, 0) / slice.length);
}

/**
 * Change vs. the average in whole percent. In a running period spending can
 * only grow, so only "already above" is certain enough to show.
 */
function change(amount: number, average: number | null, running: boolean): number | null {
  if (average === null || average <= 0) return null;
  const percent = Math.round(((amount - average) / average) * 100);
  if (running && percent <= 0) return null;
  return percent;
}

/** Index of the period where the history starts (first non-zero value). */
function firstIndex(values: number[]): number {
  const i = values.findIndex((v) => v !== 0);
  return i === -1 ? values.length : i;
}

function sumBy(periods: Period[], rows: readonly SpendRow[], range: HistoryRange): number[] {
  const index = new Map(periods.map((p, i) => [p.key, i]));
  const values = periods.map(() => 0);
  for (const r of rows) {
    const i = index.get(periodKey(range, r));
    if (i !== undefined) values[i] += r.amount;
  }
  return values.map(round2);
}

/** Merchants of `rows` by spend, with their share of `total`. */
function merchantsOf(rows: readonly SpendRow[], total: number, limit: number) {
  const byKey = new Map<string, { name: string; page: string | null; date: string; amount: number; categories: Map<string, CategoryAmount> }>();
  for (const r of rows) {
    const key = r.merchantKey ?? (r.merchant ? r.merchant.trim().toLowerCase() : null);
    if (!key || !r.merchant) continue;
    const m = byKey.get(key) ?? { name: r.merchant, page: r.merchantPage, date: r.date, amount: 0, categories: new Map() };
    if (r.date >= m.date) {
      m.name = r.merchant;
      m.page = r.merchantPage;
      m.date = r.date;
    }
    m.amount += r.amount;
    // By key: a renamed "luxus" / "Luxus" is one category here too.
    const category = m.categories.get(categoryKey(r.category)) ?? { name: r.category, amount: 0 };
    category.amount += r.amount;
    m.categories.set(categoryKey(r.category), category);
    byKey.set(key, m);
  }
  return [...byKey.values()]
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit)
    .map((m) => ({
      name: m.name,
      page: m.page,
      amount: round2(m.amount),
      share: total > 0 ? Math.round((m.amount / total) * 100) : 0,
      categories: [...m.categories.values()]
        .map((c) => ({ name: c.name, amount: round2(c.amount) }))
        .sort((a, b) => b.amount - a.amount),
    }));
}

/**
 * "80 € für Weihnachten • 45 € für Luxus" (Edu, 2026-12-23). A merchant with
 * one category shows just its name, the amount already stands beside it.
 * Categories that round to 0 € say nothing; a refund stays visible as minus.
 */
export function categoryBreakdown(categories: readonly CategoryAmount[]): string | null {
  const parts = categories.filter((c) => Math.round(c.amount) !== 0);
  if (parts.length <= 1) return (parts[0] ?? categories[0])?.name ?? null;
  // No-break space before the dot, so a wrapped line never starts with it.
  return parts.map((c) => `${formatEuroWhole(c.amount)} für ${c.name}`).join("\u00a0• ");
}

/**
 * The categories to show: the plan's (in its order) first, then names that
 * only bookings still carry (a category renamed or removed), by spend.
 */
function categoryList(plan: readonly CategoryInfo[], rows: readonly SpendRow[]) {
  const list = new Map<string, CategoryInfo>();
  for (const c of plan) list.set(categoryKey(c.name), c);
  const extra = new Map<string, { name: string; amount: number }>();
  for (const r of rows) {
    const key = categoryKey(r.category);
    if (list.has(key)) continue;
    const e = extra.get(key) ?? { name: r.category, amount: 0 };
    e.amount += r.amount;
    extra.set(key, e);
  }
  for (const [key, e] of [...extra.entries()].sort((a, b) => b[1].amount - a[1].amount)) {
    list.set(key, { name: e.name, emoji: null, monthlyEstimate: null, weeklyEstimate: null });
  }
  return list;
}

/** The "Verlauf" overview for one view. */
export function buildOverview(
  rows: readonly SpendRow[],
  plan: readonly CategoryInfo[],
  today: string,
  selected: { year: number; month: number },
  range: HistoryRange = DEFAULT_RANGE,
): Overview {
  const periods = periodsOf(today, selected, range);
  const keys = new Set(periods.map((p) => p.key));
  const inView = rows.filter((r) => keys.has(periodKey(range, r)));
  const last = periods[periods.length - 1];
  const running = last.running;
  const count = averageCount(range);

  const categories: CategoryTrend[] = [];
  const stacks: Overview["stacks"] = [];
  for (const [key, info] of categoryList(plan, inView)) {
    const own = inView.filter((r) => categoryKey(r.category) === key);
    const values = sumBy(periods, own, range);
    if (values.every((v) => v === 0) && !plan.some((c) => categoryKey(c.name) === key)) continue;
    const amount = values[values.length - 1];
    const average = averageBefore(values, firstIndex(values), count);
    stacks.push({ key, name: info.name, values });
    categories.push({
      key,
      name: info.name,
      emoji: info.emoji,
      estimate: info.monthlyEstimate !== null,
      amount,
      average,
      changePercent: change(amount, average, running),
      values,
    });
  }

  const totals = periods.map((_, i) => round2(stacks.reduce((s, c) => s + c.values[i], 0)));
  const total = totals[totals.length - 1];
  const average = averageBefore(totals, firstIndex(totals), count);
  const lastRows = inView.filter((r) => periodKey(range, r) === last.key);

  return {
    periods,
    stacks,
    totals,
    selected: { total, running, label: last.label },
    average,
    changePercent: change(total, average, running),
    categories,
    highlight: pickHighlight(categories, lastRows),
    // Rent and contracts would always lead; the list is about what varies.
    // Per booking: Amazon Prime in Fixkosten stays out, a purchase does not.
    merchants: merchantsOf(
      lastRows.filter((r) => !r.fixed),
      round2(lastRows.reduce((s, r) => s + (r.fixed ? 0 : r.amount), 0)),
      TOP_MERCHANTS,
    ),
  };
}

/**
 * The category that runs furthest above its own average, in euros: at
 * least `HIGHLIGHT_PERCENT` % and `HIGHLIGHT_EUROS` €, with the two
 * merchants that took most of it.
 */
function pickHighlight(categories: CategoryTrend[], lastRows: readonly SpendRow[]): Highlight | null {
  let best: CategoryTrend | null = null;
  for (const c of categories) {
    if (c.average === null || c.changePercent === null) continue;
    if (c.changePercent < HIGHLIGHT_PERCENT || c.amount - c.average < HIGHLIGHT_EUROS) continue;
    if (!best || c.amount - c.average > best.amount - (best.average ?? 0)) best = c;
  }
  if (!best || best.average === null || best.changePercent === null) return null;
  const own = lastRows.filter((r) => categoryKey(r.category) === best.key);
  return {
    key: best.key,
    name: best.name,
    emoji: best.emoji,
    estimate: best.estimate,
    amount: best.amount,
    average: best.average,
    percent: best.changePercent,
    merchants: merchantsOf(own, best.amount, 2).map((m) => m.name),
  };
}

/** One category over the view: bars, its Richtwert and its merchants. */
export function buildCategoryDetail(
  rows: readonly SpendRow[],
  info: CategoryInfo,
  today: string,
  selected: { year: number; month: number },
  range: HistoryRange = DEFAULT_RANGE,
): CategoryDetail {
  const periods = periodsOf(today, selected, range);
  const keys = new Set(periods.map((p) => p.key));
  const key = categoryKey(info.name);
  const own = rows.filter((r) => categoryKey(r.category) === key && keys.has(periodKey(range, r)));
  const values = sumBy(periods, own, range);

  const complete = values.filter((_, i) => i >= firstIndex(values) && !periods[i].running);
  const average = complete.length > 0 ? round2(complete.reduce((s, v) => s + v, 0) / complete.length) : null;
  const total = round2(values.reduce((s, v) => s + v, 0));

  let estimate: number | null = null;
  if (info.monthlyEstimate !== null) {
    estimate =
      isWeekRange(range)
        ? (info.weeklyEstimate ?? round2((info.monthlyEstimate * 7) / AVERAGE_DAYS_IN_MONTH))
        : info.monthlyEstimate;
  }

  const used = Math.max(periods.length - firstIndex(values), 1);
  const merchants = merchantsOf(own, total, CATEGORY_MERCHANTS).map((m) => ({
    name: m.name,
    page: m.page,
    amount: m.amount,
    share: m.share,
    perPeriod: Math.round(m.amount / used),
  }));

  return { name: info.name, emoji: info.emoji, isEstimate: info.monthlyEstimate !== null, periods, values, average, estimate, total, merchants };
}
