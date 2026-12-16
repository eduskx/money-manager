// Normalized shape of one imported bank or PayPal transaction.
// Client-safe: no Prisma, no Node APIs. Parsers produce this; the
// Transaction model (session 7) stores it.

/** Which export a transaction came from. One value per supported format. */
export type ImportSource = "dkb-giro" | "dkb-card" | "paypal";

/**
 * What a row means for the budget.
 * - `payment`: real money in or out (the normal case).
 * - `transfer`: money moved between the user's own accounts, e.g. a bank
 *   top-up of the PayPal balance. Counted once on the bank side.
 * - `currency-conversion`: PayPal's internal FX legs. Not spending.
 */
export type TransactionKind = "payment" | "transfer" | "currency-conversion";

export type ImportedTransaction = {
  source: ImportSource;
  kind: TransactionKind;
  /** ISO date `YYYY-MM-DD` the transaction counts for. */
  bookingDate: string;
  /** ISO date `YYYY-MM-DD` the money moved, if the export has it. */
  valueDate: string | null;
  /** Signed integer minor units (cents): negative = money out. */
  amountMinor: number;
  /** ISO 4217 code, e.g. `EUR`. */
  currency: string;
  /** Who was paid or who paid, as the export names them. */
  counterparty: string | null;
  counterpartyIban: string | null;
  /** Free-text purpose (Verwendungszweck, PayPal item title or note). */
  purpose: string | null;
  /** The bank's own category, e.g. "Lastschrift" or "Zahlung". */
  bookingText: string | null;
  /**
   * Stable key for dedup across overlapping imports of the same account.
   * PayPal: its transaction code. Banks without ids: a content hash plus
   * an occurrence counter (see `withContentIds`).
   */
  externalId: string;
};

/** A row the parser did not turn into a transaction, and why. */
export type SkippedRow = {
  /** 1-based line number in the file (of the row's first line). */
  line: number;
  reason: "pending" | "not-completed" | "memo" | "empty" | "invalid";
  detail?: string;
};

export type ParseResult = {
  source: ImportSource;
  /** Own account the export belongs to (IBAN or card number), if stated. */
  account: string | null;
  transactions: ImportedTransaction[];
  skipped: SkippedRow[];
};

/** The file is not a format we know, or is broken beyond single rows. */
export class ImportFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFormatError";
  }
}
