// Bank account roles: pure helpers, client-safe (no Prisma).

import type { BankBalance } from "@/lib/bank/client";

export type AccountRole = "BUDGET" | "SAVINGS" | "UNUSED";

/** The bank reports this account as a savings account (ISO 20022 "SVGS"). */
export function isSuggestedSavings(cashAccountType: string | null | undefined): boolean {
  return cashAccountType?.toUpperCase() === "SVGS";
}

/** The role a newly linked account starts with. */
export function suggestedRole(cashAccountType: string | null | undefined): AccountRole {
  return isSuggestedSavings(cashAccountType) ? "SAVINGS" : "BUDGET";
}

/** IBANs as stored: upper case, no spaces; null when empty. */
export function normalizeIban(iban: string | null | undefined): string | null {
  const clean = iban?.replace(/\s+/g, "").toUpperCase();
  return clean ? clean : null;
}

/**
 * The balance to show: booked balances first (closing booked, interim
 * booked, expected), then whatever the bank sends. Null without a EUR one.
 */
const BALANCE_ORDER = ["CLBD", "ITBD", "XPCD", "ITAV", "CLAV"];
export function pickBalance(balances: readonly BankBalance[]): number | null {
  const eur = balances.filter((b) => b.balance_amount.currency === "EUR");
  const rank = (b: BankBalance) => {
    const i = BALANCE_ORDER.indexOf(b.balance_type ?? "");
    return i === -1 ? BALANCE_ORDER.length : i;
  };
  const best = [...eur].sort((a, b) => rank(a) - rank(b))[0];
  if (!best) return null;
  const value = Number(best.balance_amount.amount);
  return Number.isFinite(value) ? value : null;
}
