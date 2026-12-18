// What each linked bank account is for (Edu, 2026-12-18). Server only.
//
// A household can link several accounts of one bank, e.g. a current
// account and a savings account. Only BUDGET accounts are the budget's Ist.
// A SAVINGS account feeds a savings account under Sparen (balance and
// movements from the bank); its bookings never count in the budget. The
// matching leg on the budget account ("Aufs Tagesgeld") is recognized by
// the counterparty IBAN and counts as Rücklage (money out) or income
// (money in), so a transfer between own accounts is counted exactly once.

import { AutoReason, BankAccountRole, Prisma, Section, type PrismaClient } from "@prisma/client";

import { loadCountingMonth } from "@/lib/entry-links";
import { memberOf } from "@/lib/household";
import { isBeforeStart } from "@/lib/budget-start";
import { loadBudgetStart } from "@/lib/budget-start-db";
import { merchantKey } from "@/lib/transaction-rules";
import { INBOX_WHERE } from "@/lib/transaction-inbox";
import { isSuggestedSavings, normalizeIban } from "@/lib/bank/roles";

type Db = PrismaClient | Prisma.TransactionClient;

export { isSuggestedSavings };

/** IBANs of the household's linked bank accounts, by role. */
async function ibansByRole(db: Db, householdId: string) {
  const accounts = await db.bankAccount.findMany({
    where: { connection: { householdId }, iban: { not: null } },
    select: { iban: true, role: true },
  });
  const of = (role: BankAccountRole) =>
    accounts.flatMap((a) => {
      const iban = a.role === role ? normalizeIban(a.iban) : null;
      return iban ? [iban] : [];
    });
  return { budget: of(BankAccountRole.BUDGET), savings: of(BankAccountRole.SAVINGS), unused: of(BankAccountRole.UNUSED) };
}

/** Normalized IBANs of the household's own savings accounts. */
export async function ownSavingsIbans(db: Db, householdId: string): Promise<Set<string>> {
  return new Set((await ibansByRole(db, householdId)).savings);
}

/**
 * Applies the account roles to the household's transactions. Safe to run
 * any number of times (first step of categorizeInbox):
 *  1. bookings of SAVINGS/UNUSED accounts leave the budget (ignored,
 *     OWN_ACCOUNT), whatever was decided before: the role is the newer and
 *     broader decision;
 *  2. such bookings of an account that is BUDGET again go back to the inbox;
 *  3. budget bookings to or from an own SAVINGS account become Rücklage or
 *     income (TRANSFER) in the month they count for, when they are in the
 *     inbox or were placed by a guess or a rule. A manual decision stays.
 * Returns how many transactions changed.
 */
export async function applyAccountRoles(db: Db, householdId: string): Promise<number> {
  const { budget, savings, unused } = await ibansByRole(db, householdId);
  const outside = [...savings, ...unused];
  let changed = 0;

  if (outside.length > 0) {
    const res = await db.transaction.updateMany({
      where: {
        householdId,
        account: { in: outside },
        // Not yet marked (written out: NOT on a nullable column skips NULLs).
        OR: [{ ignored: false }, { autoReason: null }, { autoReason: { not: AutoReason.OWN_ACCOUNT } }],
      },
      data: {
        ignored: true,
        autoReason: AutoReason.OWN_ACCOUNT,
        monthId: null,
        section: null,
        columnId: null,
        ruleId: null,
        entryId: null,
      },
    });
    changed += res.count;
  }

  const back = await db.transaction.updateMany({
    where: {
      householdId,
      autoReason: AutoReason.OWN_ACCOUNT,
      // Only accounts someone put back into the budget; a removed
      // connection's savings bookings stay out of it.
      account: { in: budget },
    },
    data: { ignored: false, autoReason: null },
  });
  changed += back.count;

  if (savings.length === 0) return changed;
  const transfers = await db.transaction.findMany({
    where: {
      householdId,
      counterpartyIban: { in: savings },
      currency: "EUR",
      matchedToId: null,
      splitFromId: null,
      splitParts: { none: {} },
      // Bank rows of budget accounts, and CSV rows without an account.
      OR: [{ account: { in: budget } }, { account: null }],
      AND: [
        {
          OR: [
            INBOX_WHERE,
            // TRANSFER too: a transfer follows the current counting rules.
            {
              autoReason: {
                in: [AutoReason.PLAN, AutoReason.MERCHANT_LIST, AutoReason.BEFORE_PLAN, AutoReason.TRANSFER],
              },
            },
            { ruleId: { not: null } },
          ],
        },
      ],
    },
    select: {
      id: true,
      bookingDate: true,
      amount: true,
      counterparty: true,
      purpose: true,
      section: true,
      monthId: true,
      autoReason: true,
    },
  });
  if (transfers.length === 0) return changed;

  const countingMonth = await loadCountingMonth(db, householdId, transfers.map((t) => t.bookingDate));
  const months = await db.month.findMany({
    where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
    select: { id: true, year: true, month: true },
  });
  const monthIdOf = new Map(months.map((m) => [`${m.year}-${m.month}`, m.id]));
  const start = await loadBudgetStart(db, householdId);
  const planMonthIds = new Set(
    months.filter((m) => !isBeforeStart({ year: m.year!, month: m.month! }, start)).map((m) => m.id),
  );
  for (const t of transfers) {
    const amount = Number(t.amount);
    const section = amount < 0 ? Section.RUECKLAGE : Section.INCOME;
    const counts = countingMonth({ ...t, key: merchantKey(t.counterparty, t.purpose), amount, ownTransfer: true });
    if (isBeforeStart(counts, start)) {
      // History stays as it is; a transfer that now counts before the start
      // leaves its plan month, the inbox handles the rest.
      // (Only rows found above: inbox, automatic or rule-placed, never a person's choice.)
      if (t.autoReason !== AutoReason.BEFORE_PLAN && (t.monthId === null || planMonthIds.has(t.monthId))) {
        const res = await db.transaction.updateMany({
          where: { id: t.id, householdId },
          data: { ignored: true, monthId: null, section: null, columnId: null, ruleId: null, entryId: null, autoReason: AutoReason.BEFORE_PLAN },
        });
        changed += res.count;
      }
      continue;
    }
    const monthId = monthIdOf.get(`${counts.year}-${counts.month}`) ?? null;
    if (t.autoReason === AutoReason.TRANSFER && t.monthId === monthId && t.section === section) continue;
    const res = await db.transaction.updateMany({
      where: { id: t.id, householdId },
      data: monthId
        ? { ignored: false, monthId, section, columnId: null, ruleId: null, entryId: null, autoReason: AutoReason.TRANSFER }
        : // The month is not there yet: wait in the inbox for it.
          { ignored: false, monthId: null, section: null, columnId: null, ruleId: null, entryId: null, autoReason: null },
    });
    changed += res.count;
  }
  return changed;
}

/**
 * The savings account a new SAVINGS bank account feeds: an existing one of
 * the same name, else a new Tagesgeld account named after the bank account.
 */
export async function savingsAccountFor(db: Db, householdId: string, name: string | null): Promise<string> {
  const label = name?.trim() || "Tagesgeld";
  const existing = await db.savingsAccount.findFirst({
    where: { householdId, name: { equals: label, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) return existing.id;
  const position = await db.savingsAccount.count({ where: { householdId } });
  const created = await db.savingsAccount.create({
    data: { householdId, name: label, type: "TAGESGELD", position },
    select: { id: true },
  });
  return created.id;
}

/**
 * Sets what one of the member's own bank accounts is for and re-applies
 * the roles. SAVINGS needs a savings account of the same household, or
 * "new" for one named after the bank account. False when not allowed.
 */
export async function setAccountRole(
  db: PrismaClient,
  args: {
    userId: string;
    householdId: string;
    accountId: string;
    role: BankAccountRole;
    savingsAccountId: string | "new" | null;
  },
): Promise<boolean> {
  const account = await db.bankAccount.findFirst({
    // Only the connection's owner, and only while still an editor.
    where: { id: args.accountId, connection: { userId: args.userId, householdId: args.householdId, household: memberOf(args.userId, "EDITOR") } },
    select: { id: true, name: true },
  });
  if (!account) return false;

  let savingsAccountId: string | null = null;
  if (args.role === BankAccountRole.SAVINGS) {
    if (args.savingsAccountId === "new" || args.savingsAccountId === null) {
      savingsAccountId = await savingsAccountFor(db, args.householdId, account.name);
    } else {
      const own = await db.savingsAccount.findFirst({
        where: { id: args.savingsAccountId, householdId: args.householdId },
        select: { id: true },
      });
      if (!own) return false;
      savingsAccountId = own.id;
    }
  }
  await db.bankAccount.update({ where: { id: account.id }, data: { role: args.role, savingsAccountId } });
  return true;
}
