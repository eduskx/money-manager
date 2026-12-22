// New months fill themselves from the Monatsgrundlage (T4, Edu 2026-12-22):
// the running month when the Monat tab opens, the next one in the last 7
// days of the month, so a salary booked then finds its month. Every month
// is filled at most once (`Household.autoMonthUntil`), so a deleted month
// stays deleted. Server only (Prisma); callers check the role.

import { prisma } from "@/lib/prisma";
import { berlinToday } from "@/lib/entry-pill";
import { nextMonth, type YearMonth } from "@/lib/entry-match";
import { daysInMonth } from "@/lib/estimate";
import { isMonthEndDay, NEXT_MONTH_INCOME_DAYS } from "@/lib/forecast";
import { createMonth, findMonthBasis, findPlanSource, previousMonth, type HouseholdScope } from "@/lib/month";
import { categorizeInbox } from "@/lib/transactions";

/** Sortable number of a month, as stored in `autoMonthUntil`: 202701. */
export const monthNumber = ({ year, month }: YearMonth) => year * 100 + month;

/** The months that should exist on this day (`YYYY-MM-DD`): the running one, near its end the next too. */
export function monthsDue(today: string): YearMonth[] {
  const [year, month, day] = today.split("-").map(Number);
  const running = { year, month };
  return isMonthEndDay(day, daysInMonth(year, month)) ? [running, nextMonth(running)] : [running];
}

/**
 * The day (`YYYY-MM-DD`) this month fills itself, null when it won't: not a
 * coming month, or the app filled it before and it was deleted.
 */
export function fillsItselfOn(month: YearMonth, autoMonthUntil: number | null, today: string): string | null {
  if (autoMonthUntil !== null && monthNumber(month) <= autoMonthUntil) return null;
  const before = previousMonth(month.year, month.month);
  const day = daysInMonth(before.year, before.month) - NEXT_MONTH_INCOME_DAYS + 1;
  const date = `${before.year}-${String(before.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return date > today ? date : null;
}

async function markFilled(householdId: string, until: number): Promise<void> {
  await prisma.household.updateMany({
    where: { id: householdId, OR: [{ autoMonthUntil: null }, { autoMonthUntil: { lt: until } }] },
    data: { autoMonthUntil: until },
  });
}

/**
 * Creates the months due today that the app has not filled before. Cheap on
 * every other visit: `autoMonthUntil` (from the loaded household) answers
 * without a query. With an empty Monatsgrundlage the month before is copied;
 * without either nothing happens, then the page shows the way to a first plan.
 */
export async function fillDueMonths(
  scope: HouseholdScope,
  autoMonthUntil: number | null,
  now = new Date(),
): Promise<void> {
  const due = monthsDue(berlinToday(now)).filter((m) => autoMonthUntil === null || monthNumber(m) > autoMonthUntil);
  if (due.length === 0) return;
  const { householdId } = scope;
  const fromBasis = (await findMonthBasis(householdId)) !== null;

  let created = false;
  for (const m of due) {
    const key = { householdId_year_month: { householdId, ...m } };
    const existing = await prisma.month.findUnique({ where: key, select: { id: true } });
    if (!existing) {
      if (!fromBasis && !(await findPlanSource(householdId, m.year, m.month))) return;
      await createMonth(scope, m.year, m.month, { autoFilled: fromBasis });
      created = true;
    }
    await markFilled(householdId, monthNumber(m));
  }
  // Bookings waiting for the month can move in now.
  if (created) await categorizeInbox(prisma, householdId);
}

/** After deleting months by hand: the ones due soon don't come back by themselves. */
export async function keepDeleted(householdId: string, deleted: YearMonth | "all", now = new Date()): Promise<void> {
  const [year, month] = berlinToday(now).split("-").map(Number);
  const candidates = [{ year, month }, nextMonth({ year, month })].map(monthNumber);
  if (deleted === "all") return markFilled(householdId, candidates[0]);
  if (candidates.includes(monthNumber(deleted))) await markFilled(householdId, monthNumber(deleted));
}

/** The note was read. */
export async function dismissAutofillNote(householdId: string, monthId: string): Promise<void> {
  await prisma.month.updateMany({ where: { id: monthId, householdId }, data: { autoFilled: false } });
}
