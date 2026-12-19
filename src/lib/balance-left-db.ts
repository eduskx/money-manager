// Database side of "übrig vom Kontostand" (Edu's pick, 2026-12-19). Pure
// math: balanceLeft in forecast.ts.

import type { Prisma, PrismaClient } from "@prisma/client";

import { isMonthEndDay } from "@/lib/forecast";
import type { YearMonth } from "@/lib/entry-match";

type Db = PrismaClient | Prisma.TransactionClient;

export type BalanceBasis = {
  /** Σ booked balance of the household's budget bank accounts. */
  balance: number;
  /** When the oldest of those balances was fetched. */
  balanceAt: Date;
  /** Income for a plan entry that came in during the last days of the month. */
  held: number;
};

/**
 * The account balance behind the running month, or null when the household
 * has no budget bank account with a balance yet (then the plan chain stays).
 * `held` = money in that paid an income entry of this month in its last
 * week: the salary of the 30th, which funds the next month.
 */
export async function loadBalanceBasis(
  db: Db,
  householdId: string,
  monthId: string,
  { year, month }: YearMonth,
): Promise<BalanceBasis | null> {
  const accounts = await db.bankAccount.findMany({
    where: {
      role: "BUDGET",
      balance: { not: null },
      balanceAt: { not: null },
      connection: { householdId },
    },
    select: { balance: true, balanceAt: true },
  });
  if (accounts.length === 0) return null;

  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const from = new Date(Date.UTC(year, month - 1, days - 6));
  const incoming = await db.transaction.findMany({
    where: {
      householdId,
      monthId,
      section: "INCOME",
      ignored: false,
      entryId: { not: null },
      source: { not: "MANUAL" },
      amount: { gt: 0 },
      bookingDate: { gte: from },
    },
    select: { amount: true, bookingDate: true },
  });
  const held = incoming
    .filter((t) => isMonthEndDay(t.bookingDate.getUTCDate(), days))
    .reduce((sum, t) => sum + Number(t.amount), 0);

  return {
    balance: accounts.reduce((sum, a) => sum + Number(a.balance), 0),
    balanceAt: new Date(
      Math.min(...accounts.map((a) => a.balanceAt!.getTime())),
    ),
    held: Math.round(held * 100) / 100,
  };
}
