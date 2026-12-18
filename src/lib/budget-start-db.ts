// The household's start point from the database. Server only.

import { BankAccountRole, type Prisma, type PrismaClient } from "@prisma/client";

import {
  budgetStartOf,
  isBeforeStart,
  monthStartDate,
  openingSuggestion,
  type BudgetStart,
  type OpeningSuggestion,
  type YearMonth,
} from "@/lib/budget-start";

type Db = PrismaClient | Prisma.TransactionClient;

export async function loadBudgetStart(db: Db, householdId: string): Promise<BudgetStart | null> {
  const h = await db.household.findUnique({
    where: { id: householdId },
    select: { startYear: true, startMonth: true, openingBalance: true },
  });
  return h ? budgetStartOf(h) : null;
}

export type StartOption = YearMonth & {
  /** From the bank balance; null without a balance of every budget account. */
  suggestion: OpeningSuggestion | null;
};

export type StartSettings = {
  start: BudgetStart | null;
  /** Months to start from: the household's months, the newest 12. */
  options: StartOption[];
};

/** Everything the start point sheet shows. */
export async function loadStartSettings(db: Db, householdId: string): Promise<StartSettings> {
  const [start, months, accounts] = await Promise.all([
    loadBudgetStart(db, householdId),
    db.month.findMany({
      where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
      select: { id: true, year: true, month: true },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      take: 12,
    }),
    db.bankAccount.findMany({
      where: { connection: { householdId }, role: BankAccountRole.BUDGET, iban: { not: null } },
      select: { iban: true, balance: true, balanceAt: true },
    }),
  ]);
  const real = months.map((m) => ({ id: m.id, year: m.year!, month: m.month! })).reverse();
  const withBalance = accounts.length > 0 && accounts.every((a) => a.balance !== null && a.balanceAt !== null);
  const ibans = accounts.map((a) => a.iban!);
  const balance = accounts.reduce((s, a) => s + Number(a.balance ?? 0), 0);

  const options = await Promise.all(
    real.map(async (m): Promise<StartOption> => {
      if (!withBalance) return { year: m.year, month: m.month, suggestion: null };
      const from = monthStartDate(m);
      const later = real.filter((o) => !isBeforeStart(o, m)).map((o) => o.id);
      const [since, counted] = await Promise.all([
        db.transaction.aggregate({
          where: { householdId, account: { in: ibans }, bookingDate: { gte: from }, source: { not: "SPLIT" } },
          _sum: { amount: true },
        }),
        db.transaction.aggregate({
          where: {
            householdId,
            account: { in: ibans },
            bookingDate: { lt: from },
            ignored: false,
            monthId: { in: later },
            currency: "EUR",
          },
          _sum: { amount: true },
        }),
      ]);
      return {
        year: m.year,
        month: m.month,
        suggestion: openingSuggestion({
          balance,
          bookedSince: Number(since._sum.amount ?? 0),
          countedLater: Number(counted._sum.amount ?? 0),
        }),
      };
    }),
  );
  return { start, options };
}
