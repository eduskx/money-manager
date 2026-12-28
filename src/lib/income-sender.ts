// Senders whose month-end money counts for the NEXT month (Edu's pick
// "Absender merken", 2026-12-28): place the salary in the next month once,
// from then on the sender is enough, no plan entry needed. Server only.
//
// Stored on the sender's income rule as `CategoryRule.monthOffset = 1`, read
// by loadCountingMonth. Forgetting the rule forgets this too.

import { Section, type Prisma, type PrismaClient } from "@prisma/client";

import { nextMonth, type YearMonth } from "@/lib/entry-match";
import { bookingMonth, isMonthEndBooking } from "@/lib/salary-month";
import { merchantKey } from "@/lib/transaction-rules";

type Db = PrismaClient | Prisma.TransactionClient;

/** `CategoryRule.monthOffset` of a sender that pays the next month. */
export const PAYS_NEXT_MONTH = 1;

type IncomeTx = {
  bookingDate: Date;
  counterparty: string | null;
  counterpartyIban: string | null;
  purpose: string | null;
  amount: number | Prisma.Decimal;
};

const same = (a: YearMonth, b: YearMonth) => a.year === b.year && a.month === b.month;

/**
 * Learns from income someone placed by hand in `month`. Month-end money in
 * the next month: its sender pays the next month from now on. Back in its own
 * calendar month: no longer (skipped with `onlyLearn`). Everything else says
 * nothing about the sender. A rule that sends the sender somewhere else than
 * income stays as it is.
 */
export async function rememberIncomeMonth(
  db: Db,
  householdId: string,
  tx: IncomeTx,
  month: YearMonth,
  { onlyLearn = false } = {},
): Promise<void> {
  const key = merchantKey(tx.counterparty, tx.purpose);
  if (!key || Number(tx.amount) <= 0 || !isMonthEndBooking(tx.bookingDate)) return;
  const booked = bookingMonth(tx.bookingDate);

  if (same(month, nextMonth(booked))) {
    // An own transfer keeps its calendar month (loadCountingMonth).
    const own = tx.counterpartyIban
      ? await db.bankAccount.count({ where: { iban: tx.counterpartyIban, connection: { householdId } } })
      : 0;
    if (own > 0) return;
    await db.categoryRule.createMany({
      data: [{ householdId, key, label: tx.counterparty ?? key, section: Section.INCOME, monthOffset: PAYS_NEXT_MONTH }],
      skipDuplicates: true,
    });
    await db.categoryRule.updateMany({
      where: { householdId, key, ignore: false, section: Section.INCOME },
      data: { monthOffset: PAYS_NEXT_MONTH },
    });
  } else if (same(month, booked) && !onlyLearn) {
    const rule = await db.categoryRule.findFirst({
      where: { householdId, key, monthOffset: PAYS_NEXT_MONTH },
      select: { id: true },
    });
    if (!rule) return;
    await db.categoryRule.update({ where: { id: rule.id }, data: { monthOffset: 0 } });
    // Earlier salaries stay where they are: without the rule they count as
    // placed by hand, so moveStrayBookings leaves them alone.
    const placed = await db.transaction.findMany({
      where: { householdId, ruleId: rule.id, monthId: { not: null } },
      select: { id: true, bookingDate: true, month: { select: { year: true, month: true } } },
    });
    const ids = placed
      .filter((t) => {
        const b = bookingMonth(t.bookingDate);
        return t.month?.year !== b.year || t.month?.month !== b.month;
      })
      .map((t) => t.id);
    if (ids.length > 0) {
      await db.transaction.updateMany({ where: { householdId, id: { in: ids } }, data: { ruleId: null } });
    }
  }
}
