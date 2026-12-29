// A savings account fed by a linked bank account (role SAVINGS, Edu
// 2026-12-18): balance and movements come from the bank, nothing is typed
// in. Server only (Prisma). Pure labels: transferLabel / budgetNote.

import { AutoReason, BankAccountRole, Section } from "@prisma/client";

import { loadMerchantNames } from "@/lib/merchant-names";
import { prisma } from "@/lib/prisma";
import { merchantNameKey } from "@/lib/transaction-rules";
import type { Movement } from "@/lib/savings-movements";
import type { SectionLabels } from "@/lib/section-labels";
import { loadSectionLabels } from "@/lib/section-labels-db";

const DAY_MS = 24 * 60 * 60 * 1000;

export type BankSavings = {
  /** Latest balance from the bank, null before the first fetch. */
  balance: number | null;
  balanceAt: Date | null;
  /** "DKB ·· 1278" */
  source: string;
  movements: Movement[];
};

/** "Vom Girokonto · Puffer" / "Aufs Girokonto": a transfer from the savings side. */
export function transferLabel(incoming: boolean, otherAccount: string, purpose: string | null): string {
  const head = `${incoming ? "Vom" : "Aufs"} ${otherAccount}`;
  const detail = purpose?.trim();
  return detail ? `${head} · ${detail.length > 40 ? `${detail.slice(0, 40)}…` : detail}` : head;
}

/** What the budget side of a transfer counted as. */
export function budgetNote(section: Section | null, sections: SectionLabels): string | null {
  return section === null || section === Section.EXPENSE ? null : `${sections[section].one} im Budget`;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The bank side of a savings account, or null when no bank account feeds
 * it. Movements are the savings account's own bookings; a transfer from or
 * to a budget account says so and what the budget made of it.
 */
export async function loadBankSavings(householdId: string, savingsAccountId: string): Promise<BankSavings | null> {
  const linked = await prisma.bankAccount.findMany({
    where: { savingsAccountId, role: BankAccountRole.SAVINGS, connection: { householdId }, iban: { not: null } },
    select: { iban: true, ibanLast4: true, name: true, balance: true, balanceAt: true, connection: { select: { aspspName: true } } },
  });
  if (linked.length === 0) return null;
  const ibans = linked.map((l) => l.iban!);

  const [rows, budgetAccounts, names, sections] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, account: { in: ibans }, autoReason: AutoReason.OWN_ACCOUNT },
      select: { id: true, bookingDate: true, amount: true, counterparty: true, counterpartyIban: true, purpose: true, createdAt: true },
      orderBy: { bookingDate: "desc" },
    }),
    prisma.bankAccount.findMany({
      where: { connection: { householdId }, role: BankAccountRole.BUDGET, iban: { not: null } },
      select: { iban: true, name: true },
    }),
    loadMerchantNames(householdId),
    loadSectionLabels(householdId),
  ]);
  const budgetName = new Map(budgetAccounts.map((b) => [b.iban!, b.name ?? "Girokonto"]));
  // The budget legs of these transfers, to say what they counted as.
  const legs = await prisma.transaction.findMany({
    where: { householdId, account: { in: [...budgetName.keys()] }, counterpartyIban: { in: ibans } },
    select: { account: true, bookingDate: true, amount: true, section: true, ignored: true },
  });

  const movements = rows.map((r): Movement => {
    const amount = Number(r.amount);
    const nameKey = merchantNameKey(r.counterparty, r.purpose);
    const own = nameKey ? names.get(nameKey) : undefined;
    const other = r.counterpartyIban ? budgetName.get(r.counterpartyIban) : undefined;
    const leg = other
      ? legs.find(
          (l) =>
            l.account === r.counterpartyIban &&
            Number(l.amount) === -amount &&
            Math.abs(l.bookingDate.getTime() - r.bookingDate.getTime()) <= 3 * DAY_MS,
        )
      : undefined;
    return {
      id: r.id,
      label: other ? transferLabel(amount >= 0, other, r.purpose) : (own ?? r.counterparty ?? r.purpose ?? "Umsatz"),
      amount,
      formula: null,
      date: day(r.bookingDate),
      year: r.bookingDate.getUTCFullYear(),
      createdAt: r.createdAt,
      fromBudget: false,
      fromBank: true,
      note: leg && !leg.ignored ? budgetNote(leg.section, sections) : null,
      locked: true,
    };
  });

  const withBalance = linked.filter((l) => l.balance !== null);
  const first = linked[0];
  return {
    balance: withBalance.length ? withBalance.reduce((s, l) => s + Number(l.balance), 0) : null,
    balanceAt: withBalance.reduce<Date | null>((d, l) => (l.balanceAt && (!d || l.balanceAt > d) ? l.balanceAt : d), null),
    source: [first.connection.aspspName, first.ibanLast4 && `·· ${first.ibanLast4}`].filter(Boolean).join(" "),
    movements,
  };
}

/** Bank balances per savings account of a household (overview tiles). */
export async function loadBankBalances(householdId: string): Promise<Map<string, number>> {
  const rows = await prisma.bankAccount.findMany({
    where: { connection: { householdId }, role: BankAccountRole.SAVINGS, savingsAccountId: { not: null }, balance: { not: null } },
    select: { savingsAccountId: true, balance: true },
  });
  const result = new Map<string, number>();
  for (const r of rows) result.set(r.savingsAccountId!, (result.get(r.savingsAccountId!) ?? 0) + Number(r.balance));
  return result;
}
