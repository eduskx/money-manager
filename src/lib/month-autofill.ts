// New months fill themselves from the Monatsgrundlage (T4, Edu 2026-12-22):
// the running month when the Monat tab opens, the next one in the last 7
// days of the month, so a salary booked then finds its month. Every month
// is filled at most once (`Household.autoMonthUntil`), so a deleted month
// stays deleted. Server only (Prisma); callers check the role.

import { prisma } from "@/lib/prisma";
import { berlinToday } from "@/lib/entry-pill";
import { nextMonth, type YearMonth } from "@/lib/entry-match";
import { daysInMonth } from "@/lib/estimate";
import { isMonthEndDay } from "@/lib/forecast";
import { lockHousehold } from "@/lib/household";
import { copyPlan, createMonth, findPlanSource, type HouseholdScope } from "@/lib/month";
import { categorizeInbox } from "@/lib/transactions";

/** Sortable number of a month, as stored in `autoMonthUntil`: 202701. */
export const monthNumber = ({ year, month }: YearMonth) => year * 100 + month;

/** The months that should exist on this day (`YYYY-MM-DD`): the running one, near its end the next too. */
export function monthsDue(today: string): YearMonth[] {
  const [year, month, day] = today.split("-").map(Number);
  const running = { year, month };
  return isMonthEndDay(day, daysInMonth(year, month)) ? [running, nextMonth(running)] : [running];
}

async function markFilled(householdId: string, until: number): Promise<void> {
  await prisma.household.updateMany({
    where: { id: householdId, OR: [{ autoMonthUntil: null }, { autoMonthUntil: { lt: until } }] },
    data: { autoMonthUntil: until },
  });
}

/** A Monatsgrundlage without entries and amounts has nothing to give. */
async function hasMonthBasis(householdId: string): Promise<boolean> {
  const template = await prisma.month.findFirst({
    where: {
      householdId,
      isTemplate: true,
      OR: [{ entries: { some: {} } }, { columns: { some: { budgetLimit: { gt: 0 } } } }],
    },
    select: { id: true },
  });
  return template !== null;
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
  const fromBasis = await hasMonthBasis(householdId);

  let created = false;
  for (const m of due) {
    const key = { householdId_year_month: { householdId, ...m } };
    const existing = await prisma.month.findUnique({ where: key, select: { id: true } });
    if (!existing) {
      if (!fromBasis && !(await findPlanSource(householdId, m.year, m.month))) return;
      await createMonth(scope, m.year, m.month, fromBasis ? "standard" : "previous", { autoFilled: fromBasis });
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

/** What the note "‹Monat› ist schon ausgefüllt" offers; null hides it. */
export async function loadAutofillNote(
  householdId: string,
  month: { id: string; year: number | null; month: number | null; autoFilled: boolean },
): Promise<{ previous: YearMonth | null } | null> {
  if (!month.autoFilled || month.year === null || month.month === null) return null;
  const previous = await findPlanSource(householdId, month.year, month.month);
  return { previous: previous ? { year: previous.year!, month: previous.month! } : null };
}

/** The note was read. */
export async function dismissAutofillNote(householdId: string, monthId: string): Promise<void> {
  await prisma.month.updateMany({ where: { id: monthId, householdId }, data: { autoFilled: false } });
}

/**
 * "Lieber den Plan vom Dezember nehmen": replaces the plan of a month the
 * app filled by the plan of the month before. The month itself stays, so its
 * bookings do too; each one goes back to the category of the same name, or
 * to the inbox when the other plan has none.
 */
export async function takePreviousPlan(householdId: string, monthId: string): Promise<boolean> {
  return prisma.$transaction(
    async (db) => {
      await lockHousehold(db, householdId);
      const month = await db.month.findFirst({
        where: { id: monthId, householdId, isTemplate: false, autoFilled: true },
        select: { id: true, year: true, month: true, columns: { select: { name: true, transactions: { select: { id: true } } } } },
      });
      if (!month) return false;
      const target = { year: month.year!, month: month.month! };
      const previous = await findPlanSource(householdId, target.year, target.month, db);
      if (!previous) return false;

      await db.entry.deleteMany({ where: { monthId } });
      await db.expenseColumn.deleteMany({ where: { monthId } });
      await copyPlan(db, previous.id, monthId, target);
      const columns = await db.expenseColumn.findMany({ where: { monthId }, select: { id: true, name: true } });
      for (const before of month.columns) {
        const after = columns.find((c) => c.name === before.name);
        if (!after || before.transactions.length === 0) continue;
        await db.transaction.updateMany({
          where: { id: { in: before.transactions.map((t) => t.id) } },
          data: { columnId: after.id },
        });
      }
      await db.month.update({ where: { id: monthId }, data: { autoFilled: false } });
      await categorizeInbox(db, householdId);
      return true;
    },
    { timeout: 30_000 },
  );
}
