// PayPal activity export ("Aktivitäten herunterladen", CSV, German
// account): `,`-separated, quoted cells, dates DD.MM.YYYY, German amounts.
// PayPal adds or drops optional columns per report, so every cell is read
// by header name, never by position.

import {
  cellAt,
  columnIndex,
  findHeaderRow,
  parseCsv,
} from "./csv";
import {
  ImportFormatError,
  type ImportedTransaction,
  type ParseResult,
  type SkippedRow,
  type TransactionKind,
} from "./types";
import { parseGermanAmountMinor, parseGermanDate, textOrNull } from "./values";

const REQUIRED = [
  "Datum",
  "Name",
  "Typ",
  "Status",
  "Währung",
  "Netto",
  "Transaktionscode",
] as const;

/** PayPal's English headers mean a non-German export (US date format). */
const ENGLISH_MARKERS = ["Transaction ID", "Gross", "Balance Impact"];

const COMPLETED = "abgeschlossen";

export function looksLikePaypal(text: string): boolean {
  const rows = parseCsv(text.slice(0, 4096), ",");
  return (
    findHeaderRow(rows, REQUIRED) >= 0 ||
    findHeaderRow(rows, ENGLISH_MARKERS) >= 0
  );
}

/**
 * Money between the PayPal balance and the user's own bank account.
 * The bank export shows the same money, so it is a transfer, not spending.
 */
function kindOf(type: string): TransactionKind {
  const t = type.toLowerCase();
  if (t.includes("währungsumrechnung")) return "currency-conversion";
  if (t.includes("bankgutschrift") || t.includes("bankkonto")) return "transfer";
  return "payment";
}

export function parsePaypal(text: string): ParseResult {
  const rows = parseCsv(text, ",");
  const headerIndex = findHeaderRow(rows, REQUIRED);
  if (headerIndex < 0) {
    if (findHeaderRow(rows, ENGLISH_MARKERS) >= 0) {
      throw new ImportFormatError(
        "PayPal-Export auf Englisch erkannt. Bitte in deutschem PayPal-Konto exportieren.",
      );
    }
    throw new ImportFormatError("Keine PayPal-Kopfzeile gefunden.");
  }

  const col = columnIndex(rows[headerIndex].cells);
  const idx = {
    date: col("Datum"),
    name: col("Name"),
    type: col("Typ"),
    status: col("Status"),
    currency: col("Währung"),
    net: col("Netto"),
    id: col("Transaktionscode"),
    item: col("Artikelbezeichnung"),
    subject: col("Betreff"),
    note: col("Hinweis"),
    impact: col("Auswirkung auf Guthaben"),
  };

  const transactions: ImportedTransaction[] = [];
  const skipped: SkippedRow[] = [];
  const seenIds = new Set<string>();

  for (const row of rows.slice(headerIndex + 1)) {
    // "Memo" rows (authorizations, holds) never touch the balance.
    if (cellAt(row, idx.impact).toLowerCase() === "memo") {
      skipped.push({ line: row.line, reason: "memo" });
      continue;
    }
    const status = cellAt(row, idx.status);
    if (status.toLowerCase() !== COMPLETED) {
      skipped.push({ line: row.line, reason: "not-completed", detail: status });
      continue;
    }
    const bookingDate = parseGermanDate(cellAt(row, idx.date));
    const amountMinor = parseGermanAmountMinor(cellAt(row, idx.net));
    const code = cellAt(row, idx.id);
    if (bookingDate === null || amountMinor === null || code === "") {
      skipped.push({
        line: row.line,
        reason: "invalid",
        detail: bookingDate === null ? "Datum" : amountMinor === null ? "Betrag" : "Transaktionscode",
      });
      continue;
    }
    const externalId = `paypal:${code}`;
    if (seenIds.has(externalId)) {
      skipped.push({ line: row.line, reason: "invalid", detail: "doppelter Transaktionscode" });
      continue;
    }
    seenIds.add(externalId);

    const type = cellAt(row, idx.type);
    transactions.push({
      source: "paypal",
      kind: kindOf(type),
      bookingDate,
      valueDate: null,
      amountMinor,
      currency: cellAt(row, idx.currency).toUpperCase() || "EUR",
      counterparty: textOrNull(cellAt(row, idx.name)),
      counterpartyIban: null,
      purpose:
        textOrNull(cellAt(row, idx.item)) ??
        textOrNull(cellAt(row, idx.subject)) ??
        textOrNull(cellAt(row, idx.note)),
      bookingText: textOrNull(type),
      externalId,
    });
  }

  return { source: "paypal", account: null, transactions, skipped };
}
