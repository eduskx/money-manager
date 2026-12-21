// The bookings of one category in one month, for the category sheet (L3,
// Edu's pick C, 2026-12-19): a Richtwert category shows what really went
// out, newest first, with the merchant or an own title. Callers pass a
// householdId they have verified.

import { keepLinkedBookings } from "@/lib/entry-delete";
import { prisma } from "@/lib/prisma";
import { loadMerchantNames } from "@/lib/merchant-names";
import { merchantKey, transactionTitle } from "@/lib/transaction-rules";
import { cleanCustomTitle, type CategoryTransaction } from "@/lib/category-bookings";

export type { CategoryTransaction } from "@/lib/category-bookings";

/**
 * Assigned, counting bookings of a category in its month (split parts
 * included, split originals and PayPal-paired bank rows left out), newest
 * first. Null when the column is not the household's.
 */
export async function loadCategoryTransactions(
  householdId: string,
  columnId: string,
): Promise<CategoryTransaction[] | null> {
  const column = await prisma.expenseColumn.findFirst({
    where: { id: columnId, month: { householdId, isTemplate: false } },
    select: { monthId: true, name: true },
  });
  if (!column) return null;
  return loadBookings(householdId, column.monthId, { section: "EXPENSE", columnId }, { columnName: column.name });
}

/**
 * The same list for Einnahmen or Rücklagen of a month (Granola 2026-12-20):
 * every booking placed there, with or without a plan entry. Null when the
 * month is not one of the household's real months.
 */
export async function loadSectionTransactions(
  householdId: string,
  monthId: string,
  section: "INCOME" | "RUECKLAGE",
): Promise<CategoryTransaction[] | null> {
  const month = await prisma.month.findFirst({ where: { id: monthId, householdId, isTemplate: false }, select: { id: true } });
  if (!month) return null;
  return loadBookings(householdId, monthId, { section }, { section });
}

async function loadBookings(
  householdId: string,
  monthId: string,
  place: { section: "EXPENSE" | "INCOME" | "RUECKLAGE"; columnId?: string },
  rule: { columnName: string } | { section: "INCOME" | "RUECKLAGE" },
): Promise<CategoryTransaction[]> {
  const [rows, names] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, monthId, ...place, ignored: false, currency: "EUR" },
      select: {
        id: true,
        counterparty: true,
        purpose: true,
        bookingText: true,
        bookingDate: true,
        amount: true,
        customTitle: true,
        entry: { select: { label: true } },
      },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    }),
    loadMerchantNames(householdId),
  ]);
  const keyOf = new Map(rows.map((r) => [r.id, merchantKey(r.counterparty, r.purpose)]));
  const keys = [...new Set([...keyOf.values()].filter((k): k is string => k !== null))];
  const rules = keys.length
    ? await prisma.categoryRule.findMany({
        where: { householdId, key: { in: keys }, ignore: false, ...rule },
        select: { key: true },
      })
    : [];
  const here = new Set(rules.map((r) => r.key));
  // Shown the way the sheet counts: money out positive in categories and
  // Rücklagen, money in positive in Einnahmen.
  const sign = place.section === "INCOME" ? 1 : -1;
  return rows.map((r) => ({
    id: r.id,
    merchant: transactionTitle(r, names),
    customTitle: r.customTitle,
    date: r.bookingDate.toISOString().slice(0, 10),
    amount: Math.round(sign * Number(r.amount) * 100) / 100,
    bankText: [r.counterparty, r.purpose].filter(Boolean).join(" · ") || r.bookingText,
    key: keyOf.get(r.id) ?? null,
    ruleHere: here.has(keyOf.get(r.id) ?? ""),
    entryLabel: r.entry?.label.trim() || null,
  }));
}

/** Sets or clears the own title of a booking of the household. */
export async function setCustomTitle(householdId: string, id: string, input: string): Promise<boolean> {
  const title = cleanCustomTitle(input);
  if (title === undefined) return false;
  const res = await prisma.transaction.updateMany({ where: { id, householdId }, data: { customTitle: title } });
  return res.count === 1;
}

/**
 * Removes the typed entries of a category in its month (the cleanup when
 * the bookings take over, L3). Only plan entries, never bookings; their
 * links fall away by the FK, the bookings stay where they are. Returns how many went.
 */
export async function removeColumnEntries(householdId: string, columnId: string): Promise<number> {
  const where = { columnId, section: "EXPENSE", month: { householdId, isTemplate: false } } as const;
  return prisma.$transaction(async (tx) => {
    const entries = await tx.entry.findMany({ where, select: { id: true } });
    await keepLinkedBookings(tx, householdId, entries.map((e) => e.id));
    const res = await tx.entry.deleteMany({ where: { id: { in: entries.map((e) => e.id) } } });
    return res.count;
  });
}
