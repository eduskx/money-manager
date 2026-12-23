// The household's Raten (InstallmentPlan), the one place a Rate is changed
// (Edu, 2026-12-23). Its entries in the running month, later months and the
// Monatsgrundlage follow; past months keep their amounts. Server only
// (Prisma). Pure rules: installments.ts. Callers check the role; every query
// is scoped to the household they pass.

import { Prisma, Section, type InstallmentPlan } from "@prisma/client";

import { keepLinkedBookings } from "@/lib/entry-delete";
import { linkEntries, loadCountingMonth } from "@/lib/entry-links";
import { linkBookingsToEntry } from "@/lib/entry-manual-link";
import { lockHousehold } from "@/lib/household";
import { planColumn, planEntryData } from "@/lib/installment-entry";
import {
  installmentItem,
  isPaidOff,
  NO_INSTALLMENT,
  sortInstallments,
  payOffCount,
  type InstallmentItem,
  type InstallmentPlanData,
  type YearMonth,
} from "@/lib/installments";
import { loadMerchantNames } from "@/lib/merchant-names";
import { berlinYearMonth } from "@/lib/month";
import { prisma } from "@/lib/prisma";
import { countsIn } from "@/lib/recurrence";
import { transactionTitle } from "@/lib/transaction-rules";
import { categorizeInbox } from "@/lib/transactions";

type Tx = Prisma.TransactionClient;

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("de-DE") === b.trim().toLocaleLowerCase("de-DE");

export function toPlanData(plan: InstallmentPlan): InstallmentPlanData {
  return {
    id: plan.id,
    label: plan.label,
    amount: Number(plan.amount),
    count: plan.count,
    first: { year: plan.fromYear, month: plan.fromMonth },
  };
}

const rangeOf = (plan: InstallmentPlan) => ({
  installmentCount: plan.count,
  installmentFromYear: plan.fromYear,
  installmentFromMonth: plan.fromMonth,
});

/** The Monatsgrundlage and the months from `from` on. */
const monthsFrom = (householdId: string, from: YearMonth): Prisma.MonthWhereInput => ({
  householdId,
  OR: [
    { isTemplate: true },
    { isTemplate: false, year: { gt: from.year } },
    { isTemplate: false, year: from.year, month: { gte: from.month } },
  ],
});

const monthSelect = {
  id: true,
  isTemplate: true,
  year: true,
  month: true,
  columns: { select: { id: true, name: true, fixed: true, budgetLimit: true } },
  entries: {
    where: { section: Section.EXPENSE },
    select: { id: true, label: true, amount: true, columnId: true, installmentId: true, matchKey: true, position: true },
  },
} satisfies Prisma.MonthSelect;

/** Deletes entries; their bookings stay in the category. */
async function removeEntries(db: Tx, householdId: string, ids: string[]) {
  if (ids.length === 0) return;
  await keepLinkedBookings(db, householdId, ids);
  await db.entry.deleteMany({ where: { id: { in: ids } } });
}

/**
 * Brings the Rate into the Monatsgrundlage and every month from `from` on:
 * updates its entry, takes over an entry of the same name in its category,
 * or adds one. After the last installment the entry goes. Past months only
 * learn the new range, so "Rate 3 von 6" counts the same everywhere.
 * `move`: the category changed, existing entries go there too.
 */
async function syncPlan(db: Tx, plan: InstallmentPlan, from: YearMonth, now: Date, move = false) {
  const { householdId } = plan;
  const running = berlinYearMonth(now);
  await db.entry.updateMany({ where: { installmentId: plan.id }, data: rangeOf(plan) });
  const months = await db.month.findMany({ where: monthsFrom(householdId, from), select: monthSelect });
  const data = planEntryData(plan);
  for (const m of months) {
    const mine = m.entries.filter((e) => e.installmentId === plan.id);
    if (isPaidOff(rangeOf(plan), m.isTemplate ? running : { year: m.year!, month: m.month! })) {
      await removeEntries(db, householdId, mine.map((e) => e.id));
      continue;
    }
    const column = planColumn(m.columns, plan);
    const found =
      mine.length > 0
        ? mine
        : m.entries.filter((e) => e.columnId === column?.id && e.installmentId === null && sameName(e.label, plan.label));
    for (const e of found) {
      const { matchKey, ...rest } = data;
      await db.entry.update({
        where: { id: e.id },
        data: { ...rest, matchKey: e.matchKey ?? matchKey, ...(move && column ? { columnId: column.id } : {}) },
      });
      // The bookings that pay it follow into the new category.
      if (move && column && column.id !== e.columnId) {
        await db.transaction.updateMany({
          where: { householdId, entryId: e.id },
          data: { columnId: column.id, ruleId: null, autoReason: null },
        });
      }
    }
    if (found.length === 0 && column) {
      const position = Math.max(-1, ...m.entries.filter((e) => e.columnId === column.id).map((e) => e.position)) + 1;
      await db.entry.create({ data: { ...data, monthId: m.id, section: Section.EXPENSE, columnId: column.id, position } });
    }
  }
}

/**
 * Entries that became an installment ("Als Rate" on an entry, from a
 * booking) get their Rate: copies of one name and category share it.
 * Afterwards every installment entry belongs to a Rate.
 */
export async function adoptInstallments(db: Tx, householdId: string, now = new Date()): Promise<void> {
  const loose = await db.entry.findMany({
    where: { section: Section.EXPENSE, installmentCount: { not: null }, installmentId: null, month: { householdId } },
    include: { column: { select: { name: true, fixed: true } }, month: { select: { isTemplate: true, year: true, month: true } } },
  });
  // The Monatsgrundlage first, then the latest month: that copy names the Rate.
  const age = (m: (typeof loose)[number]["month"]) => (m.isTemplate ? Infinity : m.year! * 12 + m.month!);
  loose.sort((a, b) => (age(a.month) === age(b.month) ? 0 : age(b.month) - age(a.month)));
  const plans = await db.installmentPlan.findMany({ where: { householdId } });
  const running = berlinYearMonth(now);
  for (const e of loose) {
    if (!e.column || e.installmentCount === null || e.installmentFromYear === null || e.installmentFromMonth === null) continue;
    const { name, fixed } = e.column;
    let plan = plans.find(
      (p) =>
        sameName(p.label, e.label) &&
        p.fixed === fixed &&
        (fixed || sameName(p.columnName, name)) &&
        !isPaidOff(rangeOf(p), running),
    );
    if (!plan) {
      plan = await db.installmentPlan.create({
        data: {
          householdId,
          label: e.label,
          amount: e.amount,
          count: e.installmentCount,
          fromYear: e.installmentFromYear,
          fromMonth: e.installmentFromMonth,
          dueDay: e.dueDay,
          columnName: name,
          fixed,
          matchKey: e.matchKey,
        },
      });
      plans.push(plan);
    }
    await db.entry.update({ where: { id: e.id }, data: { installmentId: plan.id, ...rangeOf(plan) } });
  }
}

/**
 * The Rate is no longer one: past entries become plain ones where they
 * counted and go where they never did, then the Rate is deleted.
 */
export async function dissolvePlan(db: Tx, householdId: string, planId: string): Promise<void> {
  const entries = await db.entry.findMany({
    where: { installmentId: planId, month: { householdId, isTemplate: false } },
    select: {
      id: true, repeatMonths: true, dueMonth: true,
      installmentCount: true, installmentFromYear: true, installmentFromMonth: true,
      month: { select: { year: true, month: true } },
    },
  });
  const never = entries.filter((e) => !countsIn(e, { year: e.month.year!, month: e.month.month! })).map((e) => e.id);
  await removeEntries(db, householdId, never);
  await db.entry.updateMany({ where: { installmentId: planId }, data: { ...NO_INSTALLMENT, installmentId: null } });
  await db.installmentPlan.deleteMany({ where: { id: planId, householdId } });
}

export type InstallmentFailure = "not-found" | "no-category" | "estimate-category" | "name-taken" | "not-due" | "no-month";
export type InstallmentResult = { ok: true; id: string } | { ok: false; reason: InstallmentFailure };

const refused = (reason: InstallmentFailure) => ({ ok: false, reason }) as const;

/** A category with fixed amounts of this household, as a Rate stores it. */
async function findCategory(db: Tx, householdId: string, columnId: string) {
  const column = await db.expenseColumn.findFirst({
    where: { id: columnId, month: { householdId } },
    select: { name: true, fixed: true, budgetLimit: true },
  });
  if (!column) return refused("no-category");
  if (column.budgetLimit !== null) return refused("estimate-category");
  return { ok: true, columnName: column.name, fixed: column.fixed } as const;
}

/** Another item of this name in the category would be mixed up with the Rate. */
async function nameTaken(
  db: Tx,
  householdId: string,
  target: { label: string; columnName: string; fixed: boolean },
  running: YearMonth,
  ownId?: string,
): Promise<boolean> {
  const others = await db.entry.findMany({
    where: {
      section: Section.EXPENSE,
      label: { equals: target.label.trim(), mode: "insensitive" },
      month: monthsFrom(householdId, running),
      column: target.fixed ? { fixed: true } : { name: { equals: target.columnName, mode: "insensitive" } },
    },
    select: { installmentId: true },
  });
  return others.some((e) => e.installmentId === null || e.installmentId !== ownId);
}

export type InstallmentInput = {
  label: string;
  cents: number;
  count: number;
  first: YearMonth;
  dueDay: number | null;
  /** Any month's or the Monatsgrundlage's category with fixed amounts. */
  columnId: string;
};

/** "Neue Rate": typed before any booking exists. */
export async function createInstallment(
  householdId: string,
  input: InstallmentInput,
  now = new Date(),
): Promise<InstallmentResult> {
  return prisma.$transaction(async (db) => {
    // A double tap waits here and then finds the name taken.
    await lockHousehold(db, householdId);
    const category = await findCategory(db, householdId, input.columnId);
    if (!category.ok) return category;
    const { columnName, fixed } = category;
    const running = berlinYearMonth(now);
    const label = input.label.trim();
    if (await nameTaken(db, householdId, { label, columnName, fixed }, running)) return refused("name-taken");
    const plan = await db.installmentPlan.create({
      data: {
        householdId,
        label,
        amount: new Prisma.Decimal(input.cents).div(100),
        count: input.count,
        fromYear: input.first.year,
        fromMonth: input.first.month,
        dueDay: input.dueDay,
        columnName,
        fixed,
      },
    });
    await syncPlan(db, plan, running, now);
    await categorizeInbox(db, householdId);
    return { ok: true, id: plan.id } as const;
  });
}

/** Changes a Rate everywhere from the running month on. Only the given fields. */
export async function updateInstallment(
  householdId: string,
  id: string,
  patch: Partial<InstallmentInput>,
  now = new Date(),
): Promise<InstallmentResult> {
  return prisma.$transaction(async (db) => {
    await lockHousehold(db, householdId);
    const old = await db.installmentPlan.findFirst({ where: { id, householdId } });
    if (!old) return refused("not-found");
    const running = berlinYearMonth(now);
    let category = { columnName: old.columnName, fixed: old.fixed };
    if (patch.columnId !== undefined) {
      const found = await findCategory(db, householdId, patch.columnId);
      if (!found.ok) return found;
      category = { columnName: found.columnName, fixed: found.fixed };
    }
    const label = patch.label?.trim() ?? old.label;
    const moved = category.fixed !== old.fixed || !sameName(category.columnName, old.columnName);
    if ((moved || !sameName(label, old.label)) && (await nameTaken(db, householdId, { label, ...category }, running, id))) {
      return refused("name-taken");
    }
    const plan = await db.installmentPlan.update({
      where: { id },
      data: {
        label,
        ...category,
        ...(patch.cents === undefined ? {} : { amount: new Prisma.Decimal(patch.cents).div(100) }),
        ...(patch.count === undefined ? {} : { count: patch.count }),
        ...(patch.first === undefined ? {} : { fromYear: patch.first.year, fromMonth: patch.first.month }),
        ...(patch.dueDay === undefined ? {} : { dueDay: patch.dueDay }),
      },
    });
    await syncPlan(db, plan, running, now, patch.columnId !== undefined);
    await categorizeInbox(db, householdId);
    return { ok: true, id } as const;
  });
}

/** "Schon abbezahlt": this month's installment is the last one, and it is paid. */
export async function payOffInstallment(householdId: string, id: string, now = new Date()): Promise<InstallmentResult> {
  const plan = await prisma.installmentPlan.findFirst({ where: { id, householdId } });
  if (!plan) return refused("not-found");
  const running = berlinYearMonth(now);
  const count = payOffCount(toPlanData(plan), running);
  if (count === null) return refused("not-due");
  const result = await updateInstallment(householdId, id, { count }, now);
  if (result.ok) {
    await prisma.entry.updateMany({
      where: { installmentId: id, month: { householdId, isTemplate: false, ...running } },
      data: { markedPaid: true },
    });
  }
  return result;
}

/** "Rate löschen": gone from the running month on and from the Monatsgrundlage. Bookings and past months stay. */
export async function deleteInstallment(householdId: string, id: string, now = new Date()): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    await lockHousehold(db, householdId);
    const plan = await db.installmentPlan.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!plan) return false;
    const entries = await db.entry.findMany({
      where: { installmentId: id, month: monthsFrom(householdId, berlinYearMonth(now)) },
      select: { id: true },
    });
    await removeEntries(db, householdId, entries.map((e) => e.id));
    await dissolvePlan(db, householdId, id);
    await linkEntries(db, householdId);
    return true;
  });
}

/** Keeps a Rate in step with one of its entries that was changed as an entry (see planBooking). */
export async function followEntry(db: Tx, householdId: string, entryId: string, from: YearMonth, now = new Date()) {
  const e = await db.entry.findFirstOrThrow({ where: { id: entryId, month: { householdId } } });
  if (e.installmentId === null || e.installmentCount === null) return;
  const plan = await db.installmentPlan.update({
    where: { id: e.installmentId },
    data: {
      label: e.label,
      amount: e.amount,
      count: e.installmentCount,
      fromYear: e.installmentFromYear!,
      fromMonth: e.installmentFromMonth!,
      dueDay: e.dueDay,
      matchKey: e.matchKey,
    },
  });
  await syncPlan(db, plan, from, now);
}

/**
 * Keeps the Monatsgrundlage in step when time passes: a Rate goes once its
 * last month is over, and one that still runs is there. Called when the
 * page opens, writes only when something is off.
 */
export async function tidyBasis(householdId: string, now = new Date()): Promise<void> {
  const running = berlinYearMonth(now);
  const load = (db: Tx) =>
    Promise.all([
      db.installmentPlan.findMany({ where: { householdId } }),
      db.month.findFirst({ where: { householdId, isTemplate: true }, select: monthSelect }),
    ]);
  const isOff = (plan: InstallmentPlan, basis: Awaited<ReturnType<typeof load>>[1]) => {
    const there = basis?.entries.some((e) => e.installmentId === plan.id) ?? false;
    if (isPaidOff(rangeOf(plan), running)) return there;
    return !there && !!basis && planColumn(basis.columns, plan) !== null;
  };
  const [plans, basis] = await load(prisma);
  if (!plans.some((p) => isOff(p, basis))) return;
  await prisma.$transaction(async (db) => {
    await lockHousehold(db, householdId);
    const [plans, basis] = await load(db);
    for (const plan of plans) if (isOff(plan, basis)) await syncPlan(db, plan, running, now);
  });
}

export type InstallmentListItem = InstallmentItem & {
  columnName: string;
  /** Bookings linked to it so far. */
  payments: number;
};

/** Every Rate of the household as of the running month. */
export async function loadInstallments(householdId: string, now = new Date()): Promise<InstallmentListItem[]> {
  const running = berlinYearMonth(now);
  const plans = await prisma.installmentPlan.findMany({
    where: { householdId },
    include: {
      entries: {
        where: { month: { isTemplate: false } },
        select: {
          amount: true,
          markedPaid: true,
          month: { select: { year: true, month: true } },
          transactions: { where: { ignored: false }, select: { amount: true } },
        },
      },
    },
  });
  const items = plans.map((plan) => {
    const entry = plan.entries.find((e) => e.month.year === running.year && e.month.month === running.month);
    const linked = entry ? -entry.transactions.reduce((s, t) => s + Number(t.amount), 0) : 0;
    return {
      ...installmentItem(toPlanData(plan), running, !!entry && (entry.markedPaid || linked >= Number(entry.amount) - 0.005)),
      columnName: plan.columnName,
      payments: plan.entries.reduce((n, e) => n + e.transactions.length, 0),
    };
  });
  const extra = new Map(items.map((i) => [i.id, i]));
  return sortInstallments(items).map((i) => extra.get(i.id)!);
}

export type InstallmentColumn = { id: string; name: string; emoji: string | null; fixed: boolean; budgetLimit: null };

/** Categories a Rate can live in: fixed amounts, from the running month and the Monatsgrundlage. */
export async function loadInstallmentColumns(householdId: string, now = new Date()): Promise<InstallmentColumn[]> {
  const running = berlinYearMonth(now);
  const columns = await prisma.expenseColumn.findMany({
    where: { budgetLimit: null, month: { householdId, OR: [{ isTemplate: true }, { ...running }] } },
    select: { id: true, name: true, emoji: true, fixed: true, position: true, month: { select: { isTemplate: true } } },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  // The running month's come first, the Monatsgrundlage only adds what it lacks.
  columns.sort((a, b) => Number(a.month.isTemplate) - Number(b.month.isTemplate));
  const result: InstallmentColumn[] = [];
  for (const { id, name, emoji, fixed } of columns) {
    if (result.some((c) => (c.fixed && fixed) || sameName(c.name, name))) continue;
    result.push({ id, name, emoji, fixed, budgetLimit: null });
  }
  return result;
}

export type InstallmentDetail = InstallmentListItem & {
  dueDay: number | null;
  /** The household's own emoji of all Raten. */
  emoji: string | null;
  /** Its category among `columns`, null when that is gone. */
  columnId: string | null;
  columns: InstallmentColumn[];
  running: YearMonth;
  bookings: { id: string; title: string; date: string; amount: number }[];
};

/** Everything the sheet of one Rate shows. */
export async function loadInstallmentDetail(householdId: string, id: string, now = new Date()): Promise<InstallmentDetail | null> {
  const [items, plan, columns, bookings, names] = await Promise.all([
    loadInstallments(householdId, now),
    prisma.installmentPlan.findFirst({
      where: { id, householdId },
      include: { household: { select: { installmentEmoji: true } } },
    }),
    loadInstallmentColumns(householdId, now),
    prisma.transaction.findMany({
      where: { householdId, ignored: false, entry: { installmentId: id } },
      select: { id: true, counterparty: true, purpose: true, bookingText: true, customTitle: true, bookingDate: true, amount: true },
      orderBy: { bookingDate: "desc" },
    }),
    loadMerchantNames(householdId),
  ]);
  const item = items.find((i) => i.id === id);
  if (!plan || !item) return null;
  return {
    ...item,
    dueDay: plan.dueDay,
    emoji: plan.household.installmentEmoji,
    columnId: planColumn(columns, plan)?.id ?? null,
    columns,
    running: berlinYearMonth(now),
    bookings: bookings.map((b) => ({
      id: b.id,
      title: b.customTitle ?? transactionTitle(b, names),
      date: b.bookingDate.toISOString().slice(0, 10),
      amount: Number(b.amount),
    })),
  };
}

/**
 * "Zu welcher Rate?": the booking pays the Rate in the month it counts for.
 * A month the Rate runs in but has no entry yet (a past one) gets it.
 */
export async function assignToInstallment(householdId: string, transactionId: string, id: string): Promise<InstallmentResult> {
  const [plan, booking] = await Promise.all([
    prisma.installmentPlan.findFirst({ where: { id, householdId } }),
    prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      include: { month: { select: { year: true, month: true } } },
    }),
  ]);
  if (!plan || !booking) return refused("not-found");
  const at =
    booking.month?.year && booking.month.month
      ? { year: booking.month.year, month: booking.month.month }
      : (await loadCountingMonth(prisma, householdId, [booking.bookingDate]))(booking);
  if (!countsIn({ repeatMonths: null, dueMonth: null, ...rangeOf(plan) }, at)) return refused("not-due");

  const entryId = await prisma.$transaction(async (db) => {
    await lockHousehold(db, householdId);
    const month = await db.month.findFirst({ where: { householdId, isTemplate: false, ...at }, select: monthSelect });
    if (!month) return refused("no-month");
    const existing = month.entries.find((e) => e.installmentId === id);
    if (existing) return existing.id;
    const column = planColumn(month.columns, plan);
    if (!column) return refused("no-category");
    const position = Math.max(-1, ...month.entries.filter((e) => e.columnId === column.id).map((e) => e.position)) + 1;
    const created = await db.entry.create({
      data: { ...planEntryData(plan), monthId: month.id, section: Section.EXPENSE, columnId: column.id, position },
      select: { id: true },
    });
    return created.id;
  });
  if (typeof entryId !== "string") return entryId;
  const linked = await linkBookingsToEntry(householdId, entryId, [transactionId]);
  if (!linked.ok) return refused("not-found");
  if (linked.learnedKey) {
    await prisma.installmentPlan.updateMany({ where: { id, householdId, matchKey: null }, data: { matchKey: linked.learnedKey } });
  }
  return { ok: true, id };
}
