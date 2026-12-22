// The weeks of a weekly Richtwert in the running month (Edu, 2026-12-22):
// every week has its own amount. Weeks ahead stay set aside in full, however
// much the weeks before cost; the running week keeps what is left of its
// amount; a week that is over keeps nothing. Client-safe: no Prisma.

import { daysInMonth, weekStart } from "@/lib/estimate";

export type WeekState = "past" | "now" | "next";

export type PlannedWeek = {
  /** First and last day of the week inside the month (1..31). */
  from: number;
  to: number;
  state: WeekState;
  /**
   * The month holds most of the week's days, so the week has its amount
   * here. The few days of a week that belongs to a neighbour month only show
   * what was spent.
   */
  owned: boolean;
  spent: number;
  reserved: number;
};

export type WeekPlan = {
  /** The Richtwert per week. */
  weekly: number;
  weeks: PlannedWeek[];
  spent: number;
  reserved: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Splits the running month into its Monday weeks. `bookings` are the
 * category's expenses of the month (positive = money out). One dated outside
 * the month (assigned by hand) counts in the nearest week, so the weeks
 * always add up to what was spent. `today` = Berlin day (`YYYY-MM-DD`).
 */
export function weekPlan(
  weekly: number,
  bookings: readonly { date: string; amount: number }[],
  month: { year: number; month: number },
  today: string,
): WeekPlan {
  const prefix = `${month.year}-${String(month.month).padStart(2, "0")}`;
  const first = `${prefix}-01`;
  const last = `${prefix}-${daysInMonth(month.year, month.month)}`;
  const thisWeek = weekStart(today);

  const spentByWeek = new Map<string, number>();
  for (const b of bookings) {
    const day = b.date < first ? first : b.date > last ? last : b.date;
    const start = weekStart(day);
    spentByWeek.set(start, (spentByWeek.get(start) ?? 0) + b.amount);
  }

  const weeks: PlannedWeek[] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const spent = round2(spentByWeek.get(start) ?? 0);
    const state: WeekState = start < thisWeek ? "past" : start === thisWeek ? "now" : "next";
    // Same rule as weeksInMonth: the month of the Thursday owns the week.
    const owned = addDays(start, 3).startsWith(prefix);
    weeks.push({
      from: start < first ? 1 : Number(start.slice(8)),
      to: Number((end > last ? last : end).slice(8)),
      state,
      owned,
      spent,
      // A refund never sets aside more than the week's amount.
      reserved: owned && state !== "past" ? round2(Math.min(weekly, Math.max(0, weekly - spent))) : 0,
    });
  }

  return {
    weekly,
    weeks,
    spent: round2(weeks.reduce((sum, w) => sum + w.spent, 0)),
    reserved: round2(weeks.reduce((sum, w) => sum + w.reserved, 0)),
  };
}

/** The weeks before the running one cost more than their amounts together. */
export function earlierWeeksOver(plan: WeekPlan): boolean {
  const past = plan.weeks.filter((w) => w.state === "past" && w.owned);
  return past.reduce((sum, w) => sum + w.spent, 0) > past.length * plan.weekly + 0.005;
}
