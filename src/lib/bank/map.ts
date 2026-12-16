// Enable Banking transaction → our Transaction row. Pure, no I/O.

import { hash53 } from "@/lib/import/dedup";

import type { BankTransaction } from "./client";

export type BankTransactionDraft = {
  externalId: string;
  bookingDate: string;
  valueDate: string | null;
  /** Signed cents: negative = money out. */
  amountMinor: number;
  currency: string;
  counterparty: string | null;
  counterpartyIban: string | null;
  purpose: string | null;
  bookingText: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "12.34" / "-12.3" / "1234" → 1234 / -1230 / 123400 cents. Null if not a plain decimal. */
export function amountToMinor(amount: string): number | null {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!match) return null;
  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return sign ? -cents : cents;
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.replace(/\s+/g, " ").trim();
  return trimmed ? trimmed : null;
}

/**
 * Maps one booked transaction. Returns null for rows we cannot store
 * (no usable date or amount); the caller counts them as skipped.
 *
 * `accountKey` makes ids unique per account: the dedup key is unique per
 * household, and two accounts may reuse a bank reference.
 */
export function mapBankTransactions(
  transactions: BankTransaction[],
  accountKey: string,
): { drafts: BankTransactionDraft[]; skipped: number } {
  const drafts: BankTransactionDraft[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;

  for (const t of transactions) {
    if (t.status && t.status !== "BOOK") {
      skipped++;
      continue;
    }
    const bookingDate = [t.booking_date, t.value_date, t.transaction_date].find(
      (d): d is string => !!d && ISO_DATE.test(d),
    );
    const magnitude = amountToMinor(t.transaction_amount.amount);
    if (!bookingDate || magnitude === null) {
      skipped++;
      continue;
    }
    // The indicator gives the direction; the amount may or may not carry a sign.
    const out = t.credit_debit_indicator === "DBIT";
    const amountMinor = out ? -Math.abs(magnitude) : Math.abs(magnitude);
    // Money out: the counterparty is the creditor. Money in: the debtor.
    const party = out ? t.creditor : t.debtor;
    const partyAccount = out ? t.creditor_account : t.debtor_account;

    const draft = {
      bookingDate,
      valueDate: t.value_date && ISO_DATE.test(t.value_date) ? t.value_date : null,
      amountMinor,
      currency: t.transaction_amount.currency,
      counterparty: clean(party?.name),
      counterpartyIban: clean(partyAccount?.iban)?.replace(/ /g, "") ?? null,
      purpose: clean(t.remittance_information?.join(" ")),
      bookingText: clean(t.bank_transaction_code?.description),
    };

    // The bank's own reference when there is one. Otherwise the content,
    // with an occurrence counter for identical rows (two equal coffees).
    const reference = clean(t.entry_reference) ?? clean(t.transaction_id);
    let id: string;
    if (reference) {
      id = `ref:${reference}`;
    } else {
      const key = [
        draft.bookingDate,
        draft.amountMinor,
        draft.currency,
        draft.counterparty ?? "",
        draft.counterpartyIban ?? "",
        draft.purpose ?? "",
      ].join("\u001f");
      const occurrence = (seen.get(key) ?? 0) + 1;
      seen.set(key, occurrence);
      id = `hash:${hash53(key)}:${occurrence}`;
    }
    drafts.push({ ...draft, externalId: `bank:${accountKey}:${id}` });
  }
  return { drafts, skipped };
}
