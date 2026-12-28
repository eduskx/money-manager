// Database side of "übrig vom Kontostand" (Edu's pick, 2026-12-19). Pure
// math: balanceLeft in forecast.ts.

import type { Prisma, PrismaClient } from "@prisma/client";

import { loadCountingMonth } from "@/lib/entry-links";
import type { YearMonth } from "@/lib/entry-match";

type Db = PrismaClient | Prisma.TransactionClient;

export type BalanceBasis = {
  /** Σ booked balance of the household's budget bank accounts. */
  balance: number;
  /** When the oldest of those balances was fetched. */
  balanceAt: Date;
  /** Money in that counts for a later month (salary of the 30th). */
  held: number;
};

/**
 * The account balance behind the running month, or null when the household
 * has no budget bank account with a balance yet (then the plan chain stays).
 * `held` = money in that sits in a later month, or that waits in the inbox
 * and counts for the next one (countingMonth: the salary of the 30th): it is
 * on the account but funds that later month.
 */
export async function loadBalanceBasis(
  db: Db,
  householdId: string,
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
  const until = new Date(Date.UTC(year, month, 1));
  const moneyIn = { householdId, ignored: false, source: { not: "MANUAL" }, amount: { gt: 0 } } satisfies Prisma.TransactionWhereInput;
  const [later, open] = await Promise.all([
    // Placed in a later month: the place decides, also one chosen by hand.
    db.transaction.aggregate({
      where: {
        ...moneyIn,
        bookingDate: { lt: until },
        month: { isTemplate: false, OR: [{ year: { gt: year } }, { year, month: { gt: month } }] },
      },
      _sum: { amount: true },
    }),
    // Still in the inbox: held when it counts for the next month.
    db.transaction.findMany({
      where: { ...moneyIn, monthId: null, bookingDate: { gte: from, lt: until } },
      select: { amount: true, bookingDate: true, counterparty: true, purpose: true, counterpartyIban: true },
    }),
  ]);
  const countsFor = await loadCountingMonth(db, householdId, open.map((t) => t.bookingDate));
  const held = open
    .filter((t) => {
      const counts = countsFor(t);
      return counts.year !== year || counts.month !== month;
    })
    .reduce((sum, t) => sum + Number(t.amount), Number(later._sum.amount ?? 0));

  return {
    balance: accounts.reduce((sum, a) => sum + Number(a.balance), 0),
    balanceAt: new Date(
      Math.min(...accounts.map((a) => a.balanceAt!.getTime())),
    ),
    held: Math.round(held * 100) / 100,
  };
}
