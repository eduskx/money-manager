// Steady charges the plan does not know yet, sorted into the categories of
// the running month (T4, Edu's pick A, 2026-12-22): the tile says "3
// gefunden", the sheet lists them with ticks. Server only (Prisma); callers
// check the role. What counts as steady: plan-suggestions.ts.

import { lockHousehold } from "@/lib/household";
import { loadPlanSuggestions, planBooking } from "@/lib/plan-from-booking";
import type { PlanSuggestion } from "@/lib/plan-suggestions";
import { prisma } from "@/lib/prisma";
import { bookingMonth } from "@/lib/salary-month";
import { findColumnByName } from "@/lib/transaction-rules";
import { categorizeInbox } from "@/lib/transactions";

/** One line of the list in the category sheet. */
export type ColumnSuggestion = Pick<PlanSuggestion, "transactionId" | "key" | "name" | "cents" | "dueDay" | "bookings"> & {
  repeatMonths: 1 | 12;
};

type Placed = {
  suggestion: PlanSuggestion;
  /** The category in the month of the newest booking: the entry starts there. */
  sourceColumnId: string;
  /** The same category in the shown month. */
  shownColumnId: string;
};

/** Accepting many at once runs long: one lock, one transaction. */
const ACCEPT_TIMEOUT_MS = 30_000;

/**
 * Where each suggestion belongs. A booking still in the inbox goes to the
 * Fixkosten. Left out: installments (the Raten sheet suggests those) and
 * categories with a Richtwert, whose entries don't count.
 */
async function placeSuggestions(householdId: string, monthId: string, now: Date): Promise<Placed[]> {
  const suggestions = (await loadPlanSuggestions(householdId, now)).filter((s) => s.kind === "fixed");
  if (suggestions.length === 0) return [];
  const columnSelect = { id: true, name: true, fixed: true, budgetLimit: true } as const;
  const [bookings, months] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, id: { in: suggestions.map((s) => s.transactionId) } },
      select: { id: true, bookingDate: true, monthId: true, columnId: true },
    }),
    prisma.month.findMany({
      where: { householdId, isTemplate: false },
      select: { id: true, year: true, month: true, columns: { select: columnSelect } },
    }),
  ]);
  const shown = months.find((m) => m.id === monthId);
  if (!shown) return [];
  const bookingOf = new Map(bookings.map((b) => [b.id, b]));

  return suggestions.flatMap((suggestion) => {
    const booking = bookingOf.get(suggestion.transactionId);
    if (!booking) return [];
    const booked = bookingMonth(booking.bookingDate);
    const source = months.find((m) =>
      booking.monthId ? m.id === booking.monthId : m.year === booked.year && m.month === booked.month,
    );
    const from = source?.columns.find((c) => (booking.columnId ? c.id === booking.columnId : c.fixed));
    if (!from || from.budgetLimit !== null) return [];
    const to = from.fixed ? shown.columns.find((c) => c.fixed) : findColumnByName(shown.columns, from.name);
    if (!to || to.budgetLimit !== null) return [];
    return [{ suggestion, sourceColumnId: from.id, shownColumnId: to.id }];
  });
}

/** The suggestions of a month's categories, by column id. */
export async function loadColumnSuggestions(
  householdId: string,
  monthId: string,
  now = new Date(),
): Promise<Record<string, ColumnSuggestion[]>> {
  const byColumn: Record<string, ColumnSuggestion[]> = {};
  for (const { suggestion: s, shownColumnId } of await placeSuggestions(householdId, monthId, now)) {
    (byColumn[shownColumnId] ??= []).push({
      transactionId: s.transactionId,
      key: s.key,
      name: s.name,
      cents: s.cents,
      dueDay: s.dueDay,
      bookings: s.bookings,
      repeatMonths: s.repeatMonths,
    });
  }
  return byColumn;
}

/**
 * Puts the chosen suggestions into the plan: each becomes a repeating entry
 * in its newest booking's month, later months and the Monatsgrundlage. The
 * list is worked out again here, so only real suggestions of this household
 * can be accepted. Returns how many were added and the names that were
 * refused (an entry of that name is there already).
 */
export async function acceptSuggestions(
  householdId: string,
  monthId: string,
  transactionIds: readonly string[],
  now = new Date(),
): Promise<{ added: number; refused: string[] }> {
  const chosen = new Set(transactionIds);
  // Before the transaction: production has one connection per function, so a
  // query outside the running transaction would wait for it forever.
  const placed = (await placeSuggestions(householdId, monthId, now)).filter((p) =>
    chosen.has(p.suggestion.transactionId),
  );
  if (placed.length === 0) return { added: 0, refused: [] };
  return prisma.$transaction(
    async (db) => {
      await lockHousehold(db, householdId);
      const refused: string[] = [];
      for (const { suggestion, sourceColumnId } of placed) {
        const result = await planBooking(db, householdId, {
          transactionId: suggestion.transactionId,
          columnId: sourceColumnId,
          label: suggestion.name.slice(0, 80),
          dueDay: suggestion.dueDay,
          schedule: { kind: "repeat", every: suggestion.repeatMonths },
        });
        if (!result.ok) refused.push(suggestion.name);
      }
      const added = placed.length - refused.length;
      if (added > 0) await categorizeInbox(db, householdId);
      return { added, refused };
    },
    { timeout: ACCEPT_TIMEOUT_MS },
  );
}
