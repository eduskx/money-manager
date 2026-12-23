// From a booking to a plan entry in one step (T2): suggestions for steady
// charges and installments, and turning one booking into a repeating entry
// or an installment. Server only (Prisma). Pure rules: plan-suggestions.ts.
// Callers check the role; every query is scoped to the household they pass.

import { AutoReason, Prisma, Section } from "@prisma/client";

import { shiftMonth } from "@/lib/booking-detail";
import { berlinToday } from "@/lib/entry-pill";
import { lockHousehold } from "@/lib/household";
import { isPaidOff, NO_INSTALLMENT, normalizeInstallment, type YearMonth } from "@/lib/installments";
import { loadMerchantNames } from "@/lib/merchant-names";
import { entryNameFor, isSteadyMerchant, suggestPlanEntries, type PlanSuggestion } from "@/lib/plan-suggestions";
import { prisma } from "@/lib/prisma";
import { countsIn, normalizeRecurrence, type RepeatMonths } from "@/lib/recurrence";
import { bookingMonth } from "@/lib/salary-month";
import { loadSubscriptionChoices } from "@/lib/subscription-choices";
import { findColumnByName, merchantKey, merchantNameKey, transactionTitle } from "@/lib/transaction-rules";
import { categorizeInbox } from "@/lib/transactions";

type Tx = Prisma.TransactionClient;

/** Far enough back for two yearly charges. */
const LOOKBACK_DAYS = 400;

/** Money out that can pay an entry: no PayPal-paired bank row, no split original. */
const payingWhere = {
  currency: "EUR",
  amount: { lt: 0 },
  matchedToId: null,
  splitParts: { none: {} },
} satisfies Prisma.TransactionWhereInput;

const toCents = (amount: Prisma.Decimal) => Math.round(Math.abs(Number(amount)) * 100);

/** Steady charges and installments the household's plan does not know yet. */
export async function loadPlanSuggestions(householdId: string, now = new Date()): Promise<PlanSuggestion[]> {
  const today = berlinToday(now);
  const [year, month] = today.split("-").map(Number);
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - LOOKBACK_DAYS * 86_400_000);
  const [rows, entries, names, choices] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        householdId,
        ...payingWhere,
        splitFromId: null,
        bookingDate: { gte: since },
        AND: [
          // History from before the first plan month still proves a rhythm.
          { OR: [{ ignored: false }, { autoReason: AutoReason.BEFORE_PLAN }] },
          // Money put aside is no expense.
          { OR: [{ section: null }, { section: Section.EXPENSE }] },
        ],
      },
      select: {
        id: true,
        counterparty: true,
        purpose: true,
        bookingText: true,
        bookingDate: true,
        amount: true,
        ignored: true,
        columnId: true,
        month: { select: { year: true, month: true } },
      },
    }),
    prisma.entry.findMany({
      where: {
        section: { in: [Section.EXPENSE, Section.RUECKLAGE] },
        month: { householdId },
        OR: [
          { month: { OR: [{ isTemplate: true }, { year: { gt: year } }, { year, month: { gte: month } }] } },
          { transactions: { some: { bookingDate: { gte: since } } } },
        ],
      },
      select: {
        label: true,
        matchKey: true,
        installmentCount: true,
        installmentFromYear: true,
        installmentFromMonth: true,
        transactions: { select: { counterparty: true, purpose: true } },
      },
    }),
    loadMerchantNames(householdId),
    loadSubscriptionChoices(householdId),
  ]);
  return suggestPlanEntries({
    bookings: rows.flatMap((r) => {
      const key = merchantNameKey(r.counterparty, r.purpose);
      if (!key) return [];
      return {
        id: r.id,
        key,
        name: transactionTitle(r, names),
        date: r.bookingDate.toISOString().slice(0, 10),
        cents: toCents(r.amount),
        counterparty: r.counterparty,
        purpose: r.purpose,
        month: r.month?.year && r.month.month ? { year: r.month.year, month: r.month.month } : null,
        columnId: r.columnId,
        usable: !r.ignored,
      };
    }),
    // A paid-off installment must not hide the next one at the same merchant.
    entries: entries
      .filter((e) => !isPaidOff(e, { year, month }))
      .map((e) => ({
        label: e.label,
        matchKey: e.matchKey,
        installment: e.installmentCount !== null,
        linkedKeys: e.transactions.flatMap((t) => merchantNameKey(t.counterparty, t.purpose) ?? []),
      })),
    hiddenKeys: choices.hiddenKeys,
    today,
  });
}

export type PlanSchedule =
  /** Every 1, 3, 6 or 12 months, counted from the booking's month. */
  | { kind: "repeat"; every: RepeatMonths }
  /** `count` monthly installments from the month `first` on. */
  | { kind: "installment"; count: number; first: YearMonth };

export type PlanFromBookingInput = {
  transactionId: string;
  /**
   * The category the entry goes to, in the booking's month. Needed while the
   * booking is in the inbox; another one than the booking's moves it there.
   */
  columnId?: string;
  /** Omitted: the linked entry's name, else the merchant's. */
  label?: string;
  /** Planned amount. Omitted: the linked entry's amount, else the booking's. */
  cents?: number;
  /** 1..31, null = no fixed day. */
  dueDay: number | null;
  schedule: PlanSchedule;
};

export type PlanFromBookingResult =
  | {
      ok: true;
      entryId: string;
      /** False when an entry of the plan was used instead of a new one. */
      created: boolean;
      /** Later months (without the Monatsgrundlage) that carry the entry now. */
      laterMonths: number;
      /** The entry recognises the merchant from now on. */
      recognises: boolean;
    }
  | {
      ok: false;
      /**
       * not-found: no such booking (or money in, ignored, split).
       * no-category: none given, or it is not in the booking's month.
       * estimate-category: a Richtwert category, its entries don't count.
       * name-taken: another entry of that name there already has a booking.
       * not-due: the booking's month is outside the installments.
       */
      reason: "not-found" | "no-category" | "estimate-category" | "name-taken" | "not-due";
    };

const sameLabel = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("de-DE") === b.trim().toLocaleLowerCase("de-DE");

/**
 * Makes the plan entry a booking pays: uses the entry it is linked to, else
 * one of the same name still without a booking, else creates it. Sets the
 * rhythm, links the booking by hand, learns the merchant and carries the
 * entry into the existing later months and the Monatsgrundlage. All or
 * nothing.
 */
export async function planFromBooking(householdId: string, input: PlanFromBookingInput): Promise<PlanFromBookingResult> {
  return prisma.$transaction(async (db) => {
    // A double tap waits here and then finds the entry of the first one.
    await lockHousehold(db, householdId);
    const result = await planBooking(db, householdId, input);
    // The learned merchant and the due months decide links and plan guesses.
    if (result.ok) await categorizeInbox(db, householdId);
    return result;
  });
}

/**
 * planFromBooking for one of several bookings: the caller holds the
 * household lock and runs `categorizeInbox` once at the end.
 */
export async function planBooking(
  db: Tx,
  householdId: string,
  input: PlanFromBookingInput,
): Promise<PlanFromBookingResult> {
  const booking = await db.transaction.findFirst({
    where: { id: input.transactionId, householdId, ignored: false, ...payingWhere },
    select: {
      id: true,
      amount: true,
      bookingDate: true,
      counterparty: true,
      purpose: true,
      bookingText: true,
      monthId: true,
      columnId: true,
      entryId: true,
    },
  });
  if (!booking) return { ok: false, reason: "not-found" } as const;

  const columnId = input.columnId ?? booking.columnId;
  const column = columnId ? await findColumn(db, householdId, columnId) : null;
  if (!column) return { ok: false, reason: "no-category" } as const;
  const at: YearMonth = { year: column.month.year!, month: column.month.month! };
  const booked = bookingMonth(booking.bookingDate);
  const inMonth = booking.monthId
    ? booking.monthId === column.monthId
    : booked.year === at.year && booked.month === at.month;
  if (!inMonth) return { ok: false, reason: "no-category" } as const;
  if (column.budgetLimit !== null) return { ok: false, reason: "estimate-category" } as const;

  const rhythm = rhythmFields(input, at);
  if (!countsIn(rhythm, at)) return { ok: false, reason: "not-due" } as const;

  const linked = column.entries.find((e) => e.id === booking.entryId) ?? null;
  const key = merchantKey(booking.counterparty, booking.purpose);
  const steady = key === null || (await isSteady(db, householdId, booking, key));
  const label =
    input.label ??
    linked?.label ??
    entryNameFor(
      transactionTitle(booking, await loadMerchantNames(householdId, db)),
      input.schedule.kind === "installment" ? "installment" : "fixed",
      steady,
    );
  const namesake = column.entries.find((e) => e.id !== linked?.id && sameLabel(e.label, label)) ?? null;
  const renames = !linked || !sameLabel(linked.label, label);
  if (namesake && renames && (linked || namesake._count.transactions > 0)) {
    return { ok: false, reason: "name-taken" } as const;
  }
  const existing = linked ?? namesake;

  const learnedKey = steady ? key : null;
  const typedAmount = input.cents === undefined ? null : new Prisma.Decimal(input.cents).div(100);
  const amount = typedAmount ?? existing?.amount ?? booking.amount.abs();
  const matchKey = existing?.matchKey ?? learnedKey;

  let entryId: string;
  if (existing) {
    entryId = existing.id;
    await db.entry.update({
      where: { id: entryId },
      // A formula belongs to the old amount.
      data: { ...rhythm, label, matchKey, amount, ...(amount.equals(existing.amount) ? {} : { formula: null }) },
    });
  } else {
    entryId = await createEntry(db, column, { ...rhythm, label, matchKey, amount });
  }

  await db.transaction.update({
    where: { id: booking.id },
    data: {
      monthId: column.monthId,
      section: Section.EXPENSE,
      columnId: column.id,
      ruleId: null,
      autoReason: null,
      entryId,
      entryManual: true,
    },
  });

  const laterMonths = await carryIntoPlan(db, householdId, column, at, {
    oldLabel: existing?.label ?? label,
    oldAmount: existing?.amount ?? null,
    data: { ...rhythm, label, matchKey, amount },
  });
  return { ok: true, entryId, created: !existing, laterMonths, recognises: matchKey !== null && matchKey === key } as const;
}

const columnSelect = {
  id: true,
  name: true,
  fixed: true,
  budgetLimit: true,
  monthId: true,
  entries: {
    select: {
      id: true,
      label: true,
      amount: true,
      matchKey: true,
      position: true,
      _count: { select: { transactions: true } },
    },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.ExpenseColumnSelect;

type Column = Prisma.ExpenseColumnGetPayload<{ select: typeof columnSelect }>;

/** A category in a real month (never the Monatsgrundlage) of this household. */
function findColumn(db: Tx, householdId: string, id: string) {
  return db.expenseColumn.findFirst({
    where: { id, month: { householdId, isTemplate: false } },
    select: { ...columnSelect, month: { select: { year: true, month: true } } },
  });
}

function rhythmFields({ schedule, dueDay }: PlanFromBookingInput, at: YearMonth) {
  return schedule.kind === "installment"
    ? {
        dueDay,
        repeatMonths: null,
        dueMonth: null,
        ...normalizeInstallment(schedule.count, schedule.first.year, schedule.first.month),
      }
    : { dueDay, ...normalizeRecurrence(schedule.every, at.month), ...NO_INSTALLMENT };
}

type EntryData = ReturnType<typeof rhythmFields> & {
  label: string;
  matchKey: string | null;
  amount: Prisma.Decimal;
};

async function createEntry(db: Tx, column: Pick<Column, "id" | "monthId" | "entries">, data: EntryData): Promise<string> {
  const position = Math.max(-1, ...column.entries.map((e) => e.position)) + 1;
  const entry = await db.entry.create({
    data: { ...data, monthId: column.monthId, section: Section.EXPENSE, columnId: column.id, position },
    select: { id: true },
  });
  return entry.id;
}

export type NewInstallmentInput = {
  /** Category with fixed amounts, in a real month. */
  columnId: string;
  label: string;
  cents: number;
  count: number;
  /** Which installment falls into the category's month (1 = it starts there). */
  number: number;
};

export type NewInstallmentResult = { ok: true } | { ok: false; reason: "no-category" | "estimate-category" | "name-taken" };

/** "Neue Rate" typed by hand: the entry in this month, later months and the Monatsgrundlage. */
export async function createInstallment(householdId: string, input: NewInstallmentInput): Promise<NewInstallmentResult> {
  return prisma.$transaction(async (db) => {
    await lockHousehold(db, householdId);
    const column = await findColumn(db, householdId, input.columnId);
    if (!column) return { ok: false, reason: "no-category" } as const;
    if (column.budgetLimit !== null) return { ok: false, reason: "estimate-category" } as const;
    if (column.entries.some((e) => sameLabel(e.label, input.label))) return { ok: false, reason: "name-taken" } as const;
    const at: YearMonth = { year: column.month.year!, month: column.month.month! };
    const first = shiftMonth(at, 1 - input.number);
    const data: EntryData = {
      dueDay: null,
      repeatMonths: null,
      dueMonth: null,
      ...normalizeInstallment(input.count, first.year, first.month),
      label: input.label,
      matchKey: null,
      amount: new Prisma.Decimal(input.cents).div(100),
    };
    await createEntry(db, column, data);
    await carryIntoPlan(db, householdId, column, at, { oldLabel: input.label, oldAmount: null, data });
    await categorizeInbox(db, householdId);
    return { ok: true } as const;
  });
}

/** Whether most of the merchant's other payments of the last year cost about the same. */
export async function isSteady(
  db: Tx,
  householdId: string,
  booking: { id: string; amount: Prisma.Decimal; bookingDate: Date },
  key: string,
): Promise<boolean> {
  const others = await db.transaction.findMany({
    where: {
      householdId,
      ...payingWhere,
      id: { not: booking.id },
      bookingDate: { gte: new Date(booking.bookingDate.getTime() - LOOKBACK_DAYS * 86_400_000) },
    },
    select: { amount: true, counterparty: true, purpose: true },
  });
  const sameMerchant = others.filter((o) => merchantKey(o.counterparty, o.purpose) === key);
  return isSteadyMerchant(toCents(booking.amount), sameMerchant.map((o) => toCents(o.amount)));
}

/**
 * Brings the entry into every later month and the Monatsgrundlage: the item
 * of the same name in the same category follows (its amount only when it
 * still had the old one), a missing one is added. Skipped: months without
 * the category or with a Richtwert there, and, for a new item, months after
 * the last installment. Returns the number of later months that have it.
 */
async function carryIntoPlan(
  db: Tx,
  householdId: string,
  column: Pick<Column, "name" | "fixed">,
  at: YearMonth,
  change: { oldLabel: string; oldAmount: Prisma.Decimal | null; data: EntryData },
): Promise<number> {
  const { oldLabel, oldAmount, data } = change;
  const months = await db.month.findMany({
    where: {
      householdId,
      OR: [
        { isTemplate: true },
        { isTemplate: false, year: { gt: at.year } },
        { isTemplate: false, year: at.year, month: { gt: at.month } },
      ],
    },
    select: { isTemplate: true, year: true, month: true, columns: { select: columnSelect } },
  });
  let laterMonths = 0;
  for (const m of months) {
    const target = column.fixed ? m.columns.find((c) => c.fixed) : findColumnByName(m.columns, column.name);
    if (!target || target.budgetLimit !== null) continue;
    const items = target.entries.filter((e) => sameLabel(e.label, oldLabel));
    for (const item of items) {
      const follows = oldAmount !== null && item.amount.equals(oldAmount) && !data.amount.equals(oldAmount);
      const { amount, matchKey, ...rest } = data;
      await db.entry.update({
        where: { id: item.id },
        data: { ...rest, matchKey: item.matchKey ?? matchKey, ...(follows ? { amount, formula: null } : {}) },
      });
    }
    if (items.length === 0) {
      if (!m.isTemplate && isPaidOff(data, { year: m.year!, month: m.month! })) continue;
      // Renamed here, but the new name exists there already: leave it alone.
      if (target.entries.some((e) => sameLabel(e.label, data.label))) continue;
      await createEntry(db, target, data);
    }
    if (!m.isTemplate) laterMonths++;
  }
  return laterMonths;
}
