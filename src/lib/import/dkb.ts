// DKB exports from the online banking introduced in 2023.
// Format: UTF-8 with BOM, `;`-separated, every cell quoted, a few lines of
// account metadata above the header, dates DD.MM.YY, German amounts.
// The pre-2023 DKB format is not supported (DKB no longer produces it).

import {
  cellAt,
  columnIndex,
  findHeaderRow,
  parseCsv,
  type CsvRow,
} from "./csv";
import { withContentIds } from "./dedup";
import {
  ImportFormatError,
  type ImportedTransaction,
  type ParseResult,
  type SkippedRow,
} from "./types";
import {
  normalizeIban,
  parseGermanAmountMinor,
  parseGermanDate,
  textOrNull,
} from "./values";

const GIRO_COLUMNS = [
  "Buchungsdatum",
  "Wertstellung",
  "Status",
  "Zahlungspflichtige*r",
  "Zahlungsempfänger*in",
  "Verwendungszweck",
  "Umsatztyp",
  "IBAN",
  "Betrag (€)",
] as const;

const CARD_COLUMNS = [
  "Belegdatum",
  "Wertstellung",
  "Status",
  "Beschreibung",
  "Umsatztyp",
  "Betrag (€)",
] as const;

/** Booked rows say "Gebucht"; "Vorgemerkt" rows can still change. */
const BOOKED = "gebucht";

export function looksLikeDkb(text: string): boolean {
  const rows = parseCsv(text.slice(0, 4096), ";");
  return (
    findHeaderRow(rows, GIRO_COLUMNS) >= 0 ||
    findHeaderRow(rows, CARD_COLUMNS) >= 0
  );
}

export function parseDkb(text: string): ParseResult {
  const rows = parseCsv(text, ";");
  const giroHeader = findHeaderRow(rows, GIRO_COLUMNS);
  if (giroHeader >= 0) return parseRows(rows, giroHeader, "dkb-giro");
  const cardHeader = findHeaderRow(rows, CARD_COLUMNS);
  if (cardHeader >= 0) return parseRows(rows, cardHeader, "dkb-card");
  throw new ImportFormatError("Keine DKB-Kopfzeile gefunden.");
}

/** The first metadata line names the account: `"Girokonto";"DE12 …"`. */
function accountFromPreamble(rows: CsvRow[], headerIndex: number): string | null {
  if (headerIndex === 0) return null;
  const cells = rows[0].cells.map((c) => c.trim()).filter(Boolean);
  const last = cells.at(-1);
  if (!last || cells.length < 2) return null;
  return /^[A-Z]{2}\d{2}[\d ]+$/i.test(last) ? normalizeIban(last) : last;
}

function parseRows(
  rows: CsvRow[],
  headerIndex: number,
  source: "dkb-giro" | "dkb-card",
): ParseResult {
  const col = columnIndex(rows[headerIndex].cells);
  const isGiro = source === "dkb-giro";
  const idx = {
    date: col(isGiro ? "Buchungsdatum" : "Belegdatum"),
    valueDate: col("Wertstellung"),
    status: col("Status"),
    payer: col("Zahlungspflichtige*r"),
    payee: col("Zahlungsempfänger*in"),
    description: col("Beschreibung"),
    purpose: col("Verwendungszweck"),
    type: col("Umsatztyp"),
    iban: col("IBAN"),
    amount: col("Betrag (€)"),
  };

  const drafts: Omit<ImportedTransaction, "externalId">[] = [];
  const skipped: SkippedRow[] = [];

  for (const row of rows.slice(headerIndex + 1)) {
    if (cellAt(row, idx.status).toLowerCase() !== BOOKED) {
      skipped.push({ line: row.line, reason: "pending" });
      continue;
    }
    const bookingDate = parseGermanDate(cellAt(row, idx.date));
    const amountMinor = parseGermanAmountMinor(cellAt(row, idx.amount));
    if (bookingDate === null || amountMinor === null) {
      skipped.push({
        line: row.line,
        reason: "invalid",
        detail: bookingDate === null ? "Datum" : "Betrag",
      });
      continue;
    }
    // Giro rows name both sides; the other side is the payee when money
    // goes out and the payer when it comes in.
    const counterparty = isGiro
      ? textOrNull(cellAt(row, amountMinor < 0 ? idx.payee : idx.payer))
      : textOrNull(cellAt(row, idx.description));

    drafts.push({
      source,
      kind: "payment",
      bookingDate,
      valueDate: parseGermanDate(cellAt(row, idx.valueDate)),
      amountMinor,
      currency: "EUR",
      counterparty,
      counterpartyIban: isGiro ? normalizeIban(cellAt(row, idx.iban)) : null,
      purpose: isGiro ? textOrNull(cellAt(row, idx.purpose)) : null,
      bookingText: textOrNull(cellAt(row, idx.type)),
    });
  }

  const account = accountFromPreamble(rows, headerIndex);
  return {
    source,
    account,
    transactions: withContentIds(drafts, account),
    skipped,
  };
}
