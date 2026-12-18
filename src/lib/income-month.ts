// Re-decides which month automatic income counts for. Server only (Prisma).
//
// The counting-month rules (entry-links.ts) only run when a booking leaves
// the inbox. When they change (salary on the 30th now counts for the next
// month, 2026-12-18), or when the plan they depend on changes later,
// income that a rule or the automatic step already placed would stay in
// the wrong month. This pass moves it. A decision someone made by hand is
// never touched (no rule, no autoReason).

import { AutoReason, Prisma, Section, type PrismaClient } from "@prisma/client";

import { planStart } from "@/lib/auto-categorize";
import { isBeforeStart, laterDate, monthStartDate } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { bookingMonth, countingEntryWhere, countsFor, ruleMonth, type CountingTx } from "@/lib/entry-links";
import { nextMonth, type EntryCandidate, type TxFacts, type YearMonth } from "@/lib/entry-match";
import { merchantKey } from "@/lib/transaction-rules";
import { ownSavingsIbans } from "@/lib/bank/account-roles";
import { normalizeIban } from "@/lib/bank/roles";

type Db = PrismaClient | Prisma.TransactionClient;
type Facts = TxFacts & { id: string };

const ymKey = ({ year, month }: YearMonth) => `${year}-${month}`;

const txSelect = {
  id: true,
  monthId: true,
  bookingDate: true,
  counterparty: true,
  purpose: true,
  amount: true,
  autoReason: true,
  ruleId: true,
  counterpartyIban: true,
} satisfies Prisma.TransactionSelect;

/**
 * Moves rule-assigned and automatically assigned income to the month it
 * counts for, oldest booking first (an earlier salary can cover a month's
 * plan and so decide where a later one goes). A target month that does not
 * exist yet sends the booking back to the inbox, where it waits. Income
 * marked "before the plan" that now counts for a plan month goes back to
 * the inbox too, for the automatic step to place. Returns how many moved.
 */
export async function recountIncome(db: Db, householdId: string): Promise<number> {
  const [months, rules, income, beforePlan] = await Promise.all([
    db.month.findMany({
      where: { householdId },
      select: {
        id: true,
        isTemplate: true,
        year: true,
        month: true,
        entries: {
          where: countingEntryWhere,
          select: { id: true, section: true, columnId: true, label: true, amount: true, dueDay: true, matchKey: true },
        },
      },
    }),
    db.categoryRule.findMany({ where: { householdId }, select: { id: true, monthOffset: true } }),
    db.transaction.findMany({
      where: { householdId, ignored: false, section: Section.INCOME, monthId: { not: null }, currency: "EUR" },
      select: txSelect,
    }),
    db.transaction.findMany({
      where: { householdId, ignored: true, autoReason: AutoReason.BEFORE_PLAN, amount: { gt: 0 }, currency: "EUR" },
      select: txSelect,
    }),
  ]);
  const real = months.filter((m) => !m.isTemplate && m.year !== null && m.month !== null);
  if (real.length === 0) return 0;

  const candidate = (e: (typeof months)[number]["entries"][number]): EntryCandidate => ({ ...e, amount: Number(e.amount) });
  const plans = new Map(real.map((m) => [ymKey({ year: m.year!, month: m.month! }), { id: m.id, entries: m.entries.map(candidate) }]));
  const template = months.find((m) => m.isTemplate)?.entries.map(candidate) ?? [];
  const offsetOf = new Map(rules.map((r) => [r.id, r.monthOffset]));
  const budgetStart = await loadBudgetStart(db, householdId);
  const savingsIbans = await ownSavingsIbans(db, householdId);
  const start = laterDate(
    planStart(real.map((m) => ({ year: m.year!, month: m.month! }))),
    budgetStart ? monthStartDate(budgetStart) : null,
  );

  const facts = (t: (typeof income)[number]): Facts => ({
    id: t.id,
    key: merchantKey(t.counterparty, t.purpose),
    counterparty: t.counterparty,
    purpose: t.purpose,
    amount: Number(t.amount),
  });
  // Running state: the income each month counts, updated as rows move.
  const incomeOf = new Map<string, Facts[]>();
  for (const t of income) incomeOf.set(t.monthId!, [...(incomeOf.get(t.monthId!) ?? []), facts(t)]);

  const counting = (tx: CountingTx): YearMonth => {
    // A month before the start point is history: it waits for nothing.
    const bookedIn = bookingMonth(tx.bookingDate);
    const booked = isBeforeStart(bookedIn, budgetStart) ? undefined : plans.get(ymKey(bookedIn));
    const following = plans.get(ymKey(nextMonth(bookingMonth(tx.bookingDate))));
    return countsFor(tx, {
      next: following?.entries ?? template,
      bookingIncome: booked?.entries.filter((e) => e.section === Section.INCOME) ?? [],
      bookingReserves: booked?.entries.filter((e) => e.section === Section.RUECKLAGE) ?? [],
      otherIncome: booked ? (incomeOf.get(booked.id) ?? []) : [],
    });
  };

  const monthYm = new Map(real.map((m) => [m.id, { year: m.year!, month: m.month! }]));
  const inPlan = (monthId: string | null) => {
    const ym = monthId ? monthYm.get(monthId) : undefined;
    return ym !== undefined && !isBeforeStart(ym, budgetStart);
  };

  const automatic = income.filter((t) => t.autoReason !== null || t.ruleId !== null);
  const rows = [...automatic, ...beforePlan].sort((a, b) => a.bookingDate.getTime() - b.bookingDate.getTime());
  let moved = 0;
  for (const t of rows) {
    const own = t.autoReason === AutoReason.TRANSFER || savingsIbans.has(normalizeIban(t.counterpartyIban) ?? "");
    const tx = { ...facts(t), bookingDate: t.bookingDate, ownTransfer: own };
    const offset = t.ruleId ? offsetOf.get(t.ruleId) : undefined;
    const target = offset !== undefined ? ruleMonth(offset, tx, counting) : counting(tx);
    const targetMonth = plans.get(ymKey(target));

    if (t.autoReason === AutoReason.BEFORE_PLAN) {
      if (!start || Date.UTC(target.year, target.month - 1, 1) < start.getTime()) continue;
      const res = await db.transaction.updateMany({
        where: { id: t.id, householdId, ignored: true, autoReason: AutoReason.BEFORE_PLAN },
        data: { ignored: false, autoReason: null },
      });
      moved += res.count;
      // It will most likely count there: let later bookings see it.
      if (res.count > 0 && targetMonth) incomeOf.set(targetMonth.id, [...(incomeOf.get(targetMonth.id) ?? []), facts(t)]);
      continue;
    }
    if (targetMonth?.id === t.monthId) continue;
    if (isBeforeStart(target, budgetStart)) {
      // History before the start point stays where it is; income that now
      // counts before the start leaves its plan month ("Puffer 2 Oktober").
      if (inPlan(t.monthId)) moved += await markBeforePlan(db, householdId, t.id);
      continue;
    }

    const res = await db.transaction.updateMany({
      // Re-check: still automatic and where we found it.
      where: {
        id: t.id,
        householdId,
        monthId: t.monthId,
        section: Section.INCOME,
        ignored: false,
        OR: [{ autoReason: { not: null } }, { ruleId: { not: null } }],
      },
      data: targetMonth
        ? { monthId: targetMonth.id, entryId: null }
        : { monthId: null, section: null, columnId: null, ruleId: null, autoReason: null, entryId: null },
    });
    if (res.count === 0) continue;
    moved += 1;
    incomeOf.set(t.monthId!, (incomeOf.get(t.monthId!) ?? []).filter((o) => o.id !== t.id));
    if (targetMonth) incomeOf.set(targetMonth.id, [...(incomeOf.get(targetMonth.id) ?? []), facts(t)]);
  }
  return moved;
}

/** Marks an automatic booking as "before the plan" (reviewed, outside the budget). */
export async function markBeforePlan(db: Db, householdId: string, id: string): Promise<number> {
  const res = await db.transaction.updateMany({
    where: { id, householdId, OR: [{ autoReason: { not: null } }, { ruleId: { not: null } }] },
    data: { ignored: true, monthId: null, section: null, columnId: null, ruleId: null, entryId: null, autoReason: AutoReason.BEFORE_PLAN },
  });
  return res.count;
}
