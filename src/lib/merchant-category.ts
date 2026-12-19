// "Kategorie" on the search's merchant card (L4, Edu's pick A): the
// merchant always goes to one category from now on (a rule), and on request
// the found bookings move there too. Server only (Prisma). Callers pass a
// householdId they have verified.

import { isBeforeStart } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { bookingMonth, linkEntries } from "@/lib/entry-links";
import { prisma } from "@/lib/prisma";
import { mayResort } from "@/lib/search-merchant";
import { findColumnByName, merchantKey } from "@/lib/transaction-rules";
import { applyRules } from "@/lib/transactions";

/** A category the card offers: its name (rules go by name) and emoji. */
export type CategoryChoice = { name: string; emoji: string | null };

/** Every category name of the household's months, once, emoji of the newest month. */
export async function loadCategoryChoices(householdId: string): Promise<CategoryChoice[]> {
  const rows = await prisma.expenseColumn.findMany({
    where: { month: { householdId, isTemplate: false } },
    orderBy: [{ month: { year: "desc" } }, { month: { month: "desc" } }, { position: "asc" }],
    select: { name: true, emoji: true },
  });
  const byLower = new Map<string, CategoryChoice>();
  for (const r of rows) {
    const name = r.name.trim();
    const lower = name.toLocaleLowerCase("de-DE");
    if (name && !byLower.has(lower)) byLower.set(lower, { name, emoji: r.emoji });
  }
  return Array.from(byLower.values());
}

export type MerchantCategoryResult = { ok: true; category: string; moved: number } | { ok: false };

/**
 * Learns "‹merchant› always in ‹category›" and applies it to the inbox.
 * With `resort`, the given bookings of the merchant that `mayResort` allows
 * move to that category in their booking month (a month without it leaves
 * them where they are). Only the household's own bookings of this merchant
 * count; the category must be one of its months'.
 */
export async function setMerchantCategory(
  householdId: string,
  args: { key: string; category: string; transactionIds: string[]; resort: boolean },
): Promise<MerchantCategoryResult> {
  const choice = findColumnByName(await loadCategoryChoices(householdId), args.category);
  if (!choice) return { ok: false };

  return prisma.$transaction(async (db) => {
    const found = await db.transaction.findMany({
      where: { householdId, id: { in: args.transactionIds }, matchedToId: null, splitFromId: null },
      orderBy: { bookingDate: "desc" },
      select: {
        id: true,
        counterparty: true,
        purpose: true,
        bookingDate: true,
        ignored: true,
        monthId: true,
        section: true,
        columnId: true,
        ruleId: true,
        autoReason: true,
        _count: { select: { splitParts: true } },
      },
    });
    const own = found.filter((t) => merchantKey(t.counterparty, t.purpose) === args.key);
    if (own.length === 0) return { ok: false } as const;

    const ruleData = {
      label: own[0].counterparty ?? args.key,
      ignore: false,
      section: "EXPENSE" as const,
      columnName: choice.name,
      monthOffset: 0,
    };
    const rule = await db.categoryRule.upsert({
      where: { householdId_key: { householdId, key: args.key } },
      create: { householdId, key: args.key, ...ruleData },
      update: ruleData,
    });

    let moved = 0;
    if (args.resort) {
      const start = await loadBudgetStart(db, householdId);
      const movable = own
        .filter((t) => mayResort({ ...t, split: t._count.splitParts > 0 }))
        .map((t) => ({ t, ...bookingMonth(t.bookingDate) }))
        .filter((m) => !isBeforeStart(m, start));
      const months = movable.length
        ? await db.month.findMany({
            where: {
              householdId,
              isTemplate: false,
              OR: movable.map(({ year, month }) => ({ year, month })),
            },
            select: { id: true, year: true, month: true, columns: { select: { id: true, name: true } } },
          })
        : [];
      const monthByKey = new Map(months.map((m) => [`${m.year}-${m.month}`, m]));
      for (const m of movable) {
        const month = monthByKey.get(`${m.year}-${m.month}`);
        const column = month ? findColumnByName(month.columns, choice.name) : null;
        if (!month || !column) continue;
        const res = await db.transaction.updateMany({
          // Re-check: nobody decided it by hand in the meantime.
          where: { id: m.t.id, householdId, ruleId: m.t.ruleId, autoReason: m.t.autoReason, section: m.t.section },
          data: {
            ignored: false,
            monthId: month.id,
            section: "EXPENSE",
            columnId: column.id,
            autoReason: null,
            ruleId: rule.id,
          },
        });
        moved += res.count;
      }
    }

    await applyRules(db, householdId);
    await linkEntries(db, householdId);
    return { ok: true, category: choice.name, moved } as const;
  });
}
