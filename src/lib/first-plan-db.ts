// The guided setup of an empty household, DB part. Server only (Prisma);
// callers check the role and pass the household.

import { TransactionKind } from "@prisma/client";

import { estimateFields } from "@/lib/category-create";
import { FIRST_PLAN_INCOME_LABEL, suggestSalary, type SetupCategory } from "@/lib/first-plan";
import { createMonth, findMonthBasis, getOrCreateTemplate, MAX_EXPENSE_COLUMNS, type HouseholdScope } from "@/lib/month";
import { prisma } from "@/lib/prisma";

/** How far back the salary suggestion looks: about three paydays. */
const SALARY_DAYS = 100;

/** No month and nothing in the Monatsgrundlage: never set up, or emptied completely. */
export async function needsSetup(householdId: string): Promise<boolean> {
  const [months, basis] = await Promise.all([
    prisma.month.count({ where: { householdId, isTemplate: false } }),
    findMonthBasis(householdId),
  ]);
  return months === 0 && basis === null;
}

/** What the setup can already fill in: the salary from the bookings, own categories left in the Monatsgrundlage. */
export async function loadSetupDefaults(
  householdId: string,
  now: Date = new Date(),
): Promise<{ salary: number | null; categories: SetupCategory[] }> {
  const [bookings, ownAccounts, columns] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        householdId,
        currency: "EUR",
        amount: { gt: 0 },
        kind: TransactionKind.PAYMENT,
        splitFromId: null,
        bookingDate: { gte: new Date(now.getTime() - SALARY_DAYS * 86_400_000) },
      },
      select: {
        bookingDate: true,
        amount: true,
        counterparty: true,
        counterpartyIban: true,
        purpose: true,
        bookingText: true,
      },
    }),
    prisma.bankAccount.findMany({ where: { connection: { householdId } }, select: { iban: true } }),
    prisma.expenseColumn.findMany({
      where: { fixed: false, month: { householdId, isTemplate: true } },
      orderBy: { position: "asc" },
      select: { name: true, emoji: true },
    }),
  ]);
  // Money moved between own accounts is no income.
  const ownIbans = new Set(ownAccounts.map((a) => a.iban).filter((iban) => iban !== null));
  return {
    salary: suggestSalary(
      bookings
        .filter((b) => b.counterpartyIban === null || !ownIbans.has(b.counterpartyIban))
        .map((b) => ({ ...b, amount: Number(b.amount), date: b.bookingDate.toISOString().slice(0, 10) })),
    ),
    categories: columns.map((c) => ({ ...c, estimate: { amount: 0, per: "month" } })),
  };
}

/**
 * Writes the setup into the Monatsgrundlage and creates the given month from
 * it. Fixkosten is always there. Without an income the household simply starts
 * with an empty plan. Does nothing and returns false for a household that
 * already has a plan, so a second submit can't overwrite a real one.
 */
export async function createFirstPlan(
  scope: HouseholdScope,
  plan: { income: number | null; categories: readonly SetupCategory[] },
  first: { year: number; month: number },
): Promise<boolean> {
  const template = await getOrCreateTemplate(scope);
  const done = await prisma.$transaction(async (tx) => {
    // Serializes two parallel submits on the same template row.
    await tx.$queryRaw`SELECT id FROM "Month" WHERE id = ${template.id} FOR UPDATE`;
    const [months, entries, amounts] = await Promise.all([
      tx.month.count({ where: { householdId: scope.householdId, isTemplate: false } }),
      tx.entry.count({ where: { monthId: template.id } }),
      tx.expenseColumn.count({ where: { monthId: template.id, budgetLimit: { gt: 0 } } }),
    ]);
    if (months > 0 || entries > 0 || amounts > 0) return false;

    await tx.expenseColumn.deleteMany({ where: { monthId: template.id, fixed: false } });
    const fixed = await tx.expenseColumn.count({ where: { monthId: template.id } });
    if (fixed === 0) {
      await tx.expenseColumn.create({ data: { monthId: template.id, name: "Fixkosten", position: 0, fixed: true } });
    }
    await tx.expenseColumn.createMany({
      data: plan.categories.slice(0, MAX_EXPENSE_COLUMNS - 1).map((c, i) => ({
        monthId: template.id,
        name: c.name,
        emoji: c.emoji,
        position: i + 1,
        ...estimateFields(c.estimate, template),
      })),
    });
    if (plan.income !== null) {
      await tx.entry.create({
        data: {
          monthId: template.id,
          section: "INCOME",
          label: FIRST_PLAN_INCOME_LABEL,
          amount: plan.income,
          position: 0,
        },
      });
    }
    return true;
  });
  if (!done) return false;

  await createMonth(scope, first.year, first.month);
  return true;
}
