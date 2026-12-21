// Loading and changing one booking for its detail sheet (T1). Assigning
// itself stays in transactions.ts. Callers pass a householdId they have
// verified.

import type { CategoryRule } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { monthChoices, type BookingDetail } from "@/lib/booking-detail";
import { linkEntries, loadCountingMonth } from "@/lib/entry-links";
import { loadMerchantNames, loadMerchants } from "@/lib/merchant-names";
import { bookingMonth } from "@/lib/salary-month";
import { merchantKey, merchantNameKey, transactionTitle } from "@/lib/transaction-rules";
import type { ManualChoice } from "@/lib/transactions";

const PLACE_SELECT = {
  counterparty: true,
  purpose: true,
  ignored: true,
  section: true,
  columnId: true,
  monthId: true,
  column: { select: { name: true } },
} as const;

type PlacedRow = {
  ignored: boolean;
  section: "INCOME" | "EXPENSE" | "RUECKLAGE" | null;
  columnId: string | null;
  monthId: string | null;
  column: { name: string } | null;
};

function placeOf(t: PlacedRow): ManualChoice | null {
  if (t.ignored) return { kind: "ignore" };
  if (!t.monthId || !t.section) return null;
  if (t.section !== "EXPENSE") return { kind: "section", section: t.section };
  return t.columnId ? { kind: "column", columnId: t.columnId } : null;
}

/** Whether the rule sends its merchant to where the booking is now. */
function ruleMatches(rule: Pick<CategoryRule, "ignore" | "section" | "columnName">, t: PlacedRow): boolean {
  if (t.ignored || rule.ignore) return t.ignored && rule.ignore;
  if (!t.section || rule.section !== t.section) return false;
  return (
    t.section !== "EXPENSE" ||
    (rule.columnName ?? "").trim().toLowerCase() === (t.column?.name ?? "").trim().toLowerCase()
  );
}

/** Everything the sheet shows; null when the booking is not the household's. */
export async function loadBookingDetail(householdId: string, id: string): Promise<BookingDetail | null> {
  const t = await prisma.transaction.findFirst({
    where: { id, householdId },
    select: {
      ...PLACE_SELECT,
      bookingText: true,
      bookingDate: true,
      amount: true,
      currency: true,
      customTitle: true,
      counterpartyIban: true,
      source: true,
      splitFromId: true,
      month: { select: { year: true, month: true } },
      entry: { select: { label: true } },
    },
  });
  if (!t) return null;

  const counts =
    t.month?.year && t.month.month
      ? { year: t.month.year, month: t.month.month }
      : (await loadCountingMonth(prisma, householdId, [t.bookingDate]))(t);
  const key = merchantKey(t.counterparty, t.purpose);
  const nameKey = merchantNameKey(t.counterparty, t.purpose);

  const [names, merchants, rule, months] = await Promise.all([
    loadMerchantNames(householdId),
    nameKey ? loadMerchants(householdId) : [],
    key ? prisma.categoryRule.findUnique({ where: { householdId_key: { householdId, key } } }) : null,
    prisma.month.findMany({
      where: { householdId, isTemplate: false, OR: monthChoices(bookingMonth(t.bookingDate), counts) },
      select: {
        year: true,
        month: true,
        columns: {
          select: { id: true, name: true, emoji: true, fixed: true, budgetLimit: true },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        },
      },
      orderBy: [{ year: "asc" }, { month: "asc" }],
    }),
  ]);

  const place = placeOf(t);
  const page = merchants.find((m) => m.key === nameKey);
  return {
    id,
    merchant: transactionTitle(t, names),
    customTitle: t.customTitle,
    bankText: [t.counterparty, t.purpose].filter(Boolean).join(" · ") || t.bookingText,
    date: t.bookingDate.toISOString().slice(0, 10),
    amount: Number(t.amount),
    currency: t.currency,
    source: t.source,
    place,
    month: counts,
    months: months.flatMap((m) =>
      m.year === null || m.month === null
        ? []
        : [
            {
              year: m.year,
              month: m.month,
              columns: m.columns.map((c) => ({
                ...c,
                budgetLimit: c.budgetLimit === null ? null : Number(c.budgetLimit),
              })),
            },
          ],
    ),
    // A part is only a share of the merchant's booking: no rule from it.
    canLearn: key !== null && t.splitFromId === null,
    always: rule !== null && ruleMatches(rule, t),
    entryLabel: t.entry?.label.trim() || null,
    merchantPage: page ? { key: page.key, count: page.count } : null,
    part: t.splitFromId !== null,
  };
}

/**
 * "Immer so zuordnen: Nein": forgets the rule that sends this merchant to
 * where the booking is. Bookings already assigned stay (FK SetNull).
 */
export async function forgetBookingRule(householdId: string, id: string): Promise<boolean> {
  const t = await prisma.transaction.findFirst({ where: { id, householdId }, select: PLACE_SELECT });
  const key = t && merchantKey(t.counterparty, t.purpose);
  if (!t || !key) return false;
  const rule = await prisma.categoryRule.findUnique({ where: { householdId_key: { householdId, key } } });
  if (!rule || !ruleMatches(rule, t)) return false;
  await prisma.categoryRule.delete({ where: { id: rule.id } });
  return true;
}

/** Deletes a booking typed by hand. Bank bookings stay: the next sync would bring them back. */
export async function deleteManualBooking(householdId: string, id: string): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const res = await db.transaction.deleteMany({
      where: { id, householdId, source: "MANUAL", splitParts: { none: {} } },
    });
    if (res.count > 0) await linkEntries(db, householdId);
    return res.count > 0;
  });
}
