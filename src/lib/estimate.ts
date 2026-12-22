// Richtwerte (estimates): a category that is planned as "about X € per week
// or per month" instead of fixed entries, such as groceries. Client-safe: no
// Prisma.
//
// The stored plan of such a category stays `ExpenseColumn.budgetLimit`, the
// amount for the whole month, so the Saldo and the carry-over chain need no
// special case. A weekly Richtwert also keeps its weekly amount
// (`estimateWeekly`); the monthly plan is derived from it for each month's
// number of weeks (4 or 5), so it matches the weeks the running month sets
// aside (week-plan.ts).

/** Average days per month, for the Standardplan (it has no month). */
export const AVERAGE_DAYS_IN_MONTH = 365.25 / 12;
/** Average weeks per month, for the same reason. */
export const AVERAGE_WEEKS_IN_MONTH = AVERAGE_DAYS_IN_MONTH / 7;

/** How many complete weeks the automatic Richtwert looks back. */
export const LEARN_WEEKS = 8;
/** Fewer complete weeks of data than this: no automatic Richtwert yet. */
export const MIN_LEARN_WEEKS = 4;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * How many Monday weeks belong to a month. A week belongs to the month that
 * holds most of its days, which is the month of its Thursday (as in ISO
 * 8601): every week counts exactly once, so a month has 4 or 5.
 */
export function weeksInMonth(year: number, month: number): number {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstThursday = 1 + ((4 - firstWeekday + 7) % 7);
  return Math.floor((daysInMonth(year, month) - firstThursday) / 7) + 1;
}

/** Weeks of a stored month; the Standardplan (no year) gets the average. */
export function weeksOf(month: { year: number | null; month: number | null }): number {
  return month.year !== null && month.month !== null ? weeksInMonth(month.year, month.month) : AVERAGE_WEEKS_IN_MONTH;
}

/** The month plan of a weekly Richtwert: weekly × weeks, in cents. */
export function monthlyFromWeekly(weekly: number, weeks: number): number {
  return round2(weekly * weeks);
}

export type EstimateColumn = {
  /** The month plan (`budgetLimit`). null = fixed entries, no Richtwert. */
  budgetLimit: number | null;
  /** Set when the Richtwert is per week. */
  estimateWeekly: number | null;
};

export function isEstimate(column: EstimateColumn): boolean {
  return column.budgetLimit !== null;
}

/**
 * What a Richtwert category will cost this month: spent so far plus the
 * Richtwert per day for the days still left (today included). `daysLeft`
 * null = the month is over, so only what was spent counts.
 */
export function expectedSpend(
  column: EstimateColumn,
  actual: number,
  month: { days: number; daysLeft: number | null },
): number {
  if (column.budgetLimit === null) return actual;
  return round2(actual + (column.budgetLimit / month.days) * Math.max(month.daysLeft ?? 0, 0));
}

// ---------------------------------------------------------------------------
// Learning from the past weeks
// ---------------------------------------------------------------------------

/** `YYYY-MM-DD` of the Monday of the week that holds `date` (`YYYY-MM-DD`). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type WeekSpend = { start: string; total: number };

export type WeeklyHistory = {
  /** The last complete weeks, oldest first (at most `LEARN_WEEKS`). */
  weeks: WeekSpend[];
  /** Spent in the running week so far. */
  current: WeekSpend;
  /** Average of `weeks`, whole euros. null with too little history. */
  average: number | null;
};

/**
 * Weekly spending of one category. `bookings` are its expenses (positive =
 * money out, refunds negative) with their booking day. Weeks before the
 * first booking don't count: a category used for three weeks is not
 * averaged over eight.
 */
export function weeklyHistory(
  bookings: readonly { date: string; amount: number }[],
  today: string,
): WeeklyHistory {
  const thisWeek = weekStart(today);
  const windowStart = addDays(thisWeek, -7 * LEARN_WEEKS);
  const first = bookings.reduce<string | null>((min, b) => (min === null || b.date < min ? b.date : min), null);
  const firstWeek = first === null ? thisWeek : weekStart(first);

  const totals = new Map<string, number>();
  for (const b of bookings) {
    const start = weekStart(b.date);
    totals.set(start, (totals.get(start) ?? 0) + b.amount);
  }

  const weeks: WeekSpend[] = [];
  for (let start = windowStart; start < thisWeek; start = addDays(start, 7)) {
    if (start < firstWeek) continue;
    weeks.push({ start, total: round2(totals.get(start) ?? 0) });
  }
  const sum = weeks.reduce((s, w) => s + w.total, 0);
  return {
    weeks,
    current: { start: thisWeek, total: round2(totals.get(thisWeek) ?? 0) },
    average: weeks.length >= MIN_LEARN_WEEKS ? Math.max(Math.round(sum / weeks.length), 0) : null,
  };
}

/** The earliest booking day that `weeklyHistory` looks at for `today`. */
export function historyFrom(today: string): string {
  return addDays(weekStart(today), -7 * LEARN_WEEKS);
}

/**
 * The stored values an automatic Richtwert gets from a learned weekly
 * average: per week it keeps the weekly amount, per month only the month
 * plan. `month` = the month's days and weeks (the averages for the plan).
 */
export function learnedEstimate(
  column: EstimateColumn,
  average: number,
  month: { days: number; weeks: number },
): { budgetLimit: number; estimateWeekly: number | null } {
  if (column.estimateWeekly !== null) {
    return { estimateWeekly: average, budgetLimit: monthlyFromWeekly(average, month.weeks) };
  }
  return { estimateWeekly: null, budgetLimit: Math.round((average * month.days) / 7) };
}

/**
 * Days left in a month, today included, from the Berlin `today`
 * (`YYYY-MM-DD`): null for a past month, all days for a future one.
 */
export function daysLeftOf(month: { year: number; month: number }, today: string): number | null {
  const [y, m, d] = today.split("-").map(Number);
  const days = daysInMonth(month.year, month.month);
  if (month.year === y && month.month === m) return days - d + 1;
  return month.year > y || (month.year === y && month.month > m) ? days : null;
}

/** The Richtwert fields of a category: the active ones and the parked ones. */
export type EstimateFields = {
  budgetLimit: number | null;
  estimateWeekly: number | null;
  estimateAuto: boolean;
  parkedLimit: number | null;
  parkedWeekly: number | null;
  parkedAuto: boolean;
};

/**
 * Switching a category between "Feste Beträge" (`sum`) and "Richtwert"
 * (`limit`) keeps the Richtwert (Edu, 2026-12-19): `sum` parks it, so only
 * the entries count, and `limit` brings it back, a weekly one with the
 * month plan of this month's weeks. Null when nothing changes (already in
 * that mode, or nothing parked). Only removing the Richtwert by hand
 * forgets it.
 */
export function switchEstimateMode(column: EstimateFields, mode: "sum" | "limit", weeks: number): EstimateFields | null {
  if (mode === "sum") {
    if (column.budgetLimit === null) return null;
    return {
      budgetLimit: null,
      estimateWeekly: null,
      estimateAuto: false,
      parkedLimit: column.budgetLimit,
      parkedWeekly: column.estimateWeekly,
      parkedAuto: column.estimateAuto,
    };
  }
  if (column.budgetLimit !== null || column.parkedLimit === null) return null;
  return {
    budgetLimit: column.parkedWeekly !== null ? monthlyFromWeekly(column.parkedWeekly, weeks) : column.parkedLimit,
    estimateWeekly: column.parkedWeekly,
    estimateAuto: column.parkedAuto,
    parkedLimit: null,
    parkedWeekly: null,
    parkedAuto: false,
  };
}
