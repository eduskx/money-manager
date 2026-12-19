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
  /** Month-end money in that counts for the next month (salary of the 30th). */
  held: number;
};

/**
 * The account balance behind the running month, or null when the household
 * has no budget bank account with a balance yet (then the plan chain stays).
 * `held` = money in during this month's last week that counts for the next
 * month (countingMonth: the salary of the 30th), placed there or still in
 * the inbox: it is on the account but funds the next month.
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
  const until = new Date(Date.UTC(year, month, 1));
  const incoming = await db.transaction.findMany({
    where: {
      householdId,
      // Not counted in this month: placed in the next one, or in the inbox.
      OR: [{ monthId: null }, { monthId: { not: monthId } }],
      ignored: false,
      source: { not: "MANUAL" },
      amount: { gt: 0 },
      bookingDate: { gte: from, lt: until },
    },
    select: { amount: true, bookingDate: true, counterparty: true, purpose: true, counterpartyIban: true },
  });
  const countsFor = await loadCountingMonth(db, householdId, incoming.map((t) => t.bookingDate));
  const held = incoming
    .filter((t) => {
      const counts = countsFor(t);
      return counts.year !== year || counts.month !== month;
    })
    .reduce((sum, t) => sum + Number(t.amount), 0);

  return {
    balance: accounts.reduce((sum, a) => sum + Number(a.balance), 0),
    balanceAt: new Date(
      Math.min(...accounts.map((a) => a.balanceAt!.getTime())),
    ),
    held: Math.round(held * 100) / 100,
  };
}
