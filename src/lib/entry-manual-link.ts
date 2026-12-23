// Linking bank bookings to a plan entry by hand ("Umsatz auswählen", S4,
// Edu's pick A: from the entry). Server only (Prisma). Pure rules:
// entry-link-picker.ts; the automatic linking: entry-links.ts.
//
// A linked booking is assigned to the entry's month, section and column as
// a manual decision (no rule, no automatic reason) and marked
// `entryManual`, so linkEntries keeps the link. The entry may learn the
// sender (income, bills, Fixkosten) so the next month links by itself.

import { Prisma, type PrismaClient, type Section } from "@prisma/client";

import {
  commonKey,
  groupForPicker,
  mayLearnByHand,
  PICKER_LIMIT,
  pickerRange,
  sameDirection,
  type PickerGroups,
  type PickerTx,
} from "@/lib/entry-link-picker";
import { linkEntries } from "@/lib/entry-links";
import type { EntryCandidate } from "@/lib/entry-match";
import { loadMerchantNames } from "@/lib/merchant-names";
import { prisma } from "@/lib/prisma";
import { merchantKey, transactionTitle } from "@/lib/transaction-rules";
import type { SectionLabels } from "@/lib/section-labels";
import { loadSectionLabels } from "@/lib/section-labels-db";

type Db = PrismaClient | Prisma.TransactionClient;

/** At most this many bookings in one link call. */
export const MAX_LINK_AT_ONCE = 20;

const entrySelect = {
  id: true,
  monthId: true,
  section: true,
  columnId: true,
  label: true,
  amount: true,
  dueDay: true,
  matchKey: true,
  month: { select: { year: true, month: true, householdId: true } },
  column: { select: { name: true, fixed: true } },
} satisfies Prisma.EntrySelect;

type EntryRow = Prisma.EntryGetPayload<{ select: typeof entrySelect }>;

/** A plan entry of a real month (never the Standardplan) of this household. */
async function findEntry(db: Db, householdId: string, entryId: string): Promise<EntryRow | null> {
  return db.entry.findFirst({
    where: { id: entryId, month: { householdId, isTemplate: false } },
    select: entrySelect,
  });
}

function candidate(e: EntryRow): EntryCandidate {
  return {
    id: e.id,
    section: e.section,
    columnId: e.columnId,
    label: e.label,
    amount: Number(e.amount),
    dueDay: e.dueDay,
    matchKey: e.matchKey,
  };
}

/** Bookings a person may link: real money, not a PayPal-paired bank row, not a split original. */
const linkableWhere = {
  ignored: false,
  currency: "EUR",
  matchedToId: null,
  splitParts: { none: {} },
} satisfies Prisma.TransactionWhereInput;

export type PickerBooking = {
  id: string;
  title: string;
  /** ISO date of the booking. */
  date: string;
  /** Signed. */
  amount: number;
  /** Where it counts now: „bei „Woche 1““, „in Einkäufe“, „Einnahme“, „zu prüfen“. */
  place: string;
  /** The month it counts for now, when that is not the entry's month. */
  otherMonth: { year: number; month: number } | null;
};

function placeText(
  r: { section: Section | null; entry: { label: string } | null; column: { name: string } | null },
  sections: SectionLabels,
): string {
  if (r.entry) return `bei „${r.entry.label}“`;
  if (r.section === "INCOME" || r.section === "RUECKLAGE") return sections[r.section].one;
  if (r.column) return `in ${r.column.name}`;
  return "zu prüfen";
}

export type LinkPicker = {
  entry: { id: string; label: string; amount: number; income: boolean; year: number; month: number };
} & { [K in keyof PickerGroups<PickerTx>]: PickerBooking[] };

/** The picker for one entry: bookings of the right direction around its month. */
export async function loadLinkPicker(householdId: string, entryId: string): Promise<LinkPicker | null> {
  const entry = await findEntry(prisma, householdId, entryId);
  if (!entry || !entry.month.year || !entry.month.month) return null;
  const ym = { year: entry.month.year, month: entry.month.month };
  const { from, to } = pickerRange(ym);
  const [rows, names, sections] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        householdId,
        ...linkableWhere,
        bookingDate: { gte: from, lte: to },
        amount: entry.section === "INCOME" ? { gt: 0 } : { lt: 0 },
        splitFromId: null,
      },
      select: {
        id: true,
        bookingDate: true,
        amount: true,
        counterparty: true,
        purpose: true,
        bookingText: true,
        entryId: true,
        section: true,
        entry: { select: { label: true } },
        column: { select: { name: true } },
        month: { select: { year: true, month: true } },
      },
      orderBy: { bookingDate: "desc" },
      take: PICKER_LIMIT,
    }),
    loadMerchantNames(householdId),
    loadSectionLabels(householdId),
  ]);
  const facts = rows.map((r) => ({
    id: r.id,
    bookingDate: r.bookingDate,
    entryId: r.entryId,
    key: merchantKey(r.counterparty, r.purpose),
    counterparty: r.counterparty,
    purpose: r.purpose,
    amount: Number(r.amount),
    row: r,
  }));
  const groups = groupForPicker(candidate(entry), facts);
  const view = (f: (typeof facts)[number]): PickerBooking => {
    const r = f.row;
    const other = r.month && (r.month.year !== ym.year || r.month.month !== ym.month) ? r.month : null;
    return {
      id: r.id,
      title: transactionTitle(r, names),
      date: r.bookingDate.toISOString().slice(0, 10),
      amount: f.amount,
      place: placeText(r, sections),
      otherMonth: other ? { year: other.year!, month: other.month! } : null,
    };
  };
  return {
    entry: { id: entry.id, label: entry.label, amount: Number(entry.amount), income: entry.section === "INCOME", ...ym },
    linked: groups.linked.map(view),
    suggested: groups.suggested.map(view),
    others: groups.others.map(view),
  };
}

/** What a link changed on one booking, so it can be undone. */
export type LinkSnapshot = {
  id: string;
  monthId: string | null;
  section: Section | null;
  columnId: string | null;
  ruleId: string | null;
  autoReason: Prisma.TransactionGetPayload<{ select: { autoReason: true } }>["autoReason"];
  entryId: string | null;
  entryManual: boolean;
};

export type LinkResult =
  | { ok: true; linked: number; learnedKey: string | null; undo: LinkSnapshot[] }
  | { ok: false };

/**
 * Links the given bookings to the entry: each moves to the entry's month,
 * section and column as a manual decision. Bookings of the wrong direction
 * (money in for a bill) are skipped. The entry learns the sender when it
 * may (mayLearnByHand) and all linked bookings share one.
 */
export async function linkBookingsToEntry(
  householdId: string,
  entryId: string,
  transactionIds: readonly string[],
): Promise<LinkResult> {
  return prisma.$transaction(async (db) => {
    const entry = await findEntry(db, householdId, entryId);
    if (!entry) return { ok: false } as const;
    const rows = await db.transaction.findMany({
      where: { id: { in: [...transactionIds] }, householdId, ...linkableWhere },
      select: {
        id: true,
        amount: true,
        counterparty: true,
        purpose: true,
        monthId: true,
        section: true,
        columnId: true,
        ruleId: true,
        autoReason: true,
        entryId: true,
        entryManual: true,
      },
    });
    const fitting = rows.filter((r) => sameDirection(entry.section, Number(r.amount)));
    if (fitting.length === 0) return { ok: false } as const;

    await db.transaction.updateMany({
      where: { id: { in: fitting.map((r) => r.id) }, householdId },
      data: {
        ignored: false,
        monthId: entry.monthId,
        section: entry.section,
        columnId: entry.section === "EXPENSE" ? entry.columnId : null,
        ruleId: null,
        autoReason: null,
        entryId: entry.id,
        entryManual: true,
      },
    });

    const key = commonKey(fitting.map((r) => merchantKey(r.counterparty, r.purpose)));
    const learnedKey =
      key && mayLearnByHand(entry, entry.column?.fixed ?? false) ? await learnKey(db, entry, key) : null;
    await linkEntries(db, householdId);

    const undo: LinkSnapshot[] = fitting.map((r) => ({
      id: r.id,
      monthId: r.monthId,
      section: r.section,
      columnId: r.columnId,
      ruleId: r.ruleId,
      autoReason: r.autoReason,
      entryId: r.entryId,
      entryManual: r.entryManual,
    }));
    return { ok: true, linked: fitting.length, learnedKey, undo } as const;
  });
}

/**
 * The entry learns the sender, and so do the Standardplan entry and the
 * entries of later months with the same section and label that know none
 * yet: next month's salary then links by itself.
 */
async function learnKey(db: Db, entry: EntryRow, key: string): Promise<string> {
  await db.entry.updateMany({ where: { id: entry.id, matchKey: null }, data: { matchKey: key } });
  await db.entry.updateMany({
    where: {
      id: { not: entry.id },
      matchKey: null,
      section: entry.section,
      label: { equals: entry.label, mode: "insensitive" },
      month: { householdId: entry.month.householdId, OR: [{ isTemplate: true }, ...laterThan(entry)] },
    },
    data: { matchKey: key },
  });
  return key;
}

function laterThan(entry: EntryRow): Prisma.MonthWhereInput[] {
  const { year, month } = entry.month;
  if (year === null || month === null) return [];
  return [{ isTemplate: false, year: { gt: year } }, { isTemplate: false, year, month: { gt: month } }];
}

/**
 * Undo of a link: puts every booking back where it was and forgets the
 * learned sender on the entries that learned it in that call.
 */
export async function restoreLinks(
  householdId: string,
  entryId: string,
  snapshots: readonly LinkSnapshot[],
  learnedKey: string | null,
): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const entry = await findEntry(db, householdId, entryId);
    if (!entry) return false;
    // Only targets of this household: a forged snapshot must not reach into another one.
    const monthIds = [...new Set(snapshots.flatMap((s) => (s.monthId ? [s.monthId] : [])))];
    const columnIds = [...new Set(snapshots.flatMap((s) => (s.columnId ? [s.columnId] : [])))];
    const ruleIds = [...new Set(snapshots.flatMap((s) => (s.ruleId ? [s.ruleId] : [])))];
    const [months, columns, rules] = await Promise.all([
      db.month.count({ where: { id: { in: monthIds }, householdId } }),
      db.expenseColumn.count({ where: { id: { in: columnIds }, month: { householdId } } }),
      db.categoryRule.count({ where: { id: { in: ruleIds }, householdId } }),
    ]);
    if (months !== monthIds.length || columns !== columnIds.length || rules !== ruleIds.length) return false;

    for (const s of snapshots) {
      await db.transaction.updateMany({
        where: { id: s.id, householdId, entryId: entry.id, entryManual: true },
        data: {
          monthId: s.monthId,
          section: s.section,
          columnId: s.columnId,
          ruleId: s.ruleId,
          autoReason: s.autoReason,
          // linkEntries below links it afresh; a manual link elsewhere stays manual.
          entryId: s.entryManual ? s.entryId : null,
          entryManual: s.entryManual,
        },
      });
    }
    if (learnedKey) await forgetKey(db, entry, learnedKey);
    await linkEntries(db, householdId);
    return true;
  });
}

/** Clears a learned sender on the entry, the Standardplan and later months (same label). */
async function forgetKey(db: Db, entry: EntryRow, key: string) {
  await db.entry.updateMany({
    where: {
      matchKey: key,
      section: entry.section,
      label: { equals: entry.label, mode: "insensitive" },
      month: { householdId: entry.month.householdId, OR: [{ id: entry.monthId }, { isTemplate: true }, ...laterThan(entry)] },
    },
    data: { matchKey: null },
  });
}

/**
 * "Verknüpfung lösen": the booking goes back to "Zu prüfen". Only a booking
 * of this entry. The entry keeps a learned sender ("Erkannt an" can be
 * switched off on its own).
 */
export async function unlinkBooking(householdId: string, entryId: string, transactionId: string): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const res = await db.transaction.updateMany({
      where: { id: transactionId, householdId, entryId, ...linkableWhere },
      data: { monthId: null, section: null, columnId: null, ruleId: null, autoReason: null, entryId: null, entryManual: false },
    });
    if (res.count === 0) return false;
    await linkEntries(db, householdId);
    return true;
  });
}

/**
 * "Künftig automatisch erkennen" on or off: on learns the sender of the
 * bookings linked to the entry (when they share one), off forgets it on the
 * entry, the Standardplan and later months.
 */
export async function setEntryRecognition(householdId: string, entryId: string, on: boolean): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const entry = await findEntry(db, householdId, entryId);
    if (!entry) return false;
    if (!on) {
      if (entry.matchKey) await forgetKey(db, entry, entry.matchKey);
    } else {
      if (entry.matchKey) return true;
      const linked = await db.transaction.findMany({
        where: { householdId, entryId: entry.id },
        select: { counterparty: true, purpose: true },
      });
      const key = commonKey(linked.map((r) => merchantKey(r.counterparty, r.purpose)));
      if (!key) return false;
      await learnKey(db, entry, key);
    }
    await linkEntries(db, householdId);
    return true;
  });
}
