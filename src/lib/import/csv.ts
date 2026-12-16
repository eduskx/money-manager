// Minimal RFC 4180 CSV reader plus helpers for bank exports.
// Client-safe. Hand-written instead of a dependency: the exports we read
// are small, and the edge cases (BOM, preamble lines, `;` vs `,`) are
// bank-specific anyway.

export type CsvRow = {
  /** 1-based line number where the row starts. */
  line: number;
  cells: string[];
};

/**
 * Turns raw bytes into text. German bank exports are either UTF-8 (often
 * with BOM) or Windows-1252, so try strict UTF-8 first and fall back.
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return stripBom(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Splits CSV text into rows of cells. Handles quoted cells with `""`
 * escapes and line breaks inside quotes, and both CRLF and LF.
 * Blank lines are dropped.
 */
export function parseCsv(text: string, delimiter: string): CsvRow[] {
  const source = stripBom(text);
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let inQuotes = false;
  let line = 1;
  let rowStart = 1;

  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== "")) rows.push({ line: rowStart, cells });
    cells = [];
    cell = "";
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      endRow();
      line++;
      rowStart = line;
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || cells.length > 0) endRow();
  return rows;
}

/** Header comparison key: trimmed, lower case, inner whitespace collapsed. */
export function normalizeHeader(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Finds the header row: the first row that contains all `required`
 * column names. Bank exports put account metadata above it.
 */
export function findHeaderRow(
  rows: CsvRow[],
  required: readonly string[],
): number {
  const wanted = required.map(normalizeHeader);
  return rows.findIndex((row) => {
    const names = new Set(row.cells.map(normalizeHeader));
    return wanted.every((name) => names.has(name));
  });
}

/** Column index by header name, for reading rows by name not position. */
export function columnIndex(header: string[]): (name: string) => number {
  const map = new Map(header.map((h, i) => [normalizeHeader(h), i]));
  return (name) => map.get(normalizeHeader(name)) ?? -1;
}

/** Cell by column index, trimmed; `""` if the row is shorter. */
export function cellAt(row: CsvRow, index: number): string {
  return index < 0 ? "" : (row.cells[index] ?? "").trim();
}
