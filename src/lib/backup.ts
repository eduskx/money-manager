// Pure helpers for the database backup and restore scripts
// (scripts/db-backup.ts, scripts/db-restore.ts). No Prisma import here, so the
// logic stays unit-testable without a database.
//
// CSV dialect: the one PostgreSQL's `COPY ... (FORMAT csv, HEADER)` reads and
// writes. That matters for NULL: an unquoted empty field is NULL, a quoted
// empty field ("") is an empty string. A backup can therefore also be loaded
// with plain `psql \copy`, without our restore script.

/** Encodes one field. `null` becomes an unquoted empty field (= SQL NULL). */
export function encodeCsvField(value: string | null): string {
  if (value === null) return "";
  if (value === "" || /[",\r\n]/.test(value) || value !== value.trim()) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

/** Encodes a header plus rows. Lines end with "\n", the file ends with one. */
export function encodeCsv(header: string[], rows: (string | null)[][]): string {
  const lines = [header.map(encodeCsvField).join(",")];
  for (const row of rows) {
    if (row.length !== header.length) {
      throw new Error(`Row has ${row.length} fields, header has ${header.length}`);
    }
    lines.push(row.map(encodeCsvField).join(","));
  }
  return lines.join("\n") + "\n";
}

/**
 * Parses CSV produced by `encodeCsv` (or by Postgres COPY). Unquoted empty
 * fields come back as `null`, quoted ones as "". Accepts "\n" and "\r\n" line
 * ends; line breaks inside quoted fields are kept as they are.
 */
export function parseCsv(text: string): (string | null)[][] {
  const rows: (string | null)[][] = [];
  let row: (string | null)[] = [];
  let field = "";
  let quoted = false; // the current field started with a quote
  let inQuotes = false; // we are between its opening and closing quote
  let i = 0;

  const endField = () => {
    row.push(quoted || field !== "" ? field : null);
    field = "";
    quoted = false;
  };

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
      } else {
        field += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && field === "" && !quoted) {
      quoted = true;
      inQuotes = true;
    } else if (ch === ",") {
      endField();
    } else if (ch === "\n" || ch === "\r") {
      endField();
      rows.push(row);
      row = [];
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else {
      field += ch;
    }
    i++;
  }
  if (inQuotes) throw new Error("CSV ends inside a quoted field");
  // A last line without a trailing newline.
  if (field !== "" || quoted || row.length > 0) {
    endField();
    rows.push(row);
  }
  return rows;
}

/** A foreign key: `table` references `references`. */
export type TableDependency = { table: string; references: string };

/**
 * Orders tables so that every table comes after the tables it references.
 * Restoring in this order never violates a foreign key. Self-references are
 * ignored; a real cycle throws, because no insert order could satisfy it.
 */
export function sortTablesByDependencies(
  tables: string[],
  dependencies: TableDependency[],
): string[] {
  const known = new Set(tables);
  const sorted: string[] = [];
  const state = new Map<string, "visiting" | "done">();

  const visit = (table: string, path: string[]) => {
    const current = state.get(table);
    if (current === "done") return;
    if (current === "visiting") {
      throw new Error(`Foreign key cycle: ${[...path, table].join(" -> ")}`);
    }
    state.set(table, "visiting");
    for (const dep of dependencies) {
      if (dep.table === table && dep.references !== table && known.has(dep.references)) {
        visit(dep.references, [...path, table]);
      }
    }
    state.set(table, "done");
    sorted.push(table);
  };

  // Sorted input makes the result stable across runs.
  for (const table of [...tables].sort()) visit(table, []);
  return sorted;
}

// Query parameters that only Prisma understands. libpq tools such as pg_dump
// reject unknown parameters, so they have to go before the URL is handed over.
const PRISMA_ONLY_PARAMS = [
  "schema",
  "pgbouncer",
  "connection_limit",
  "pool_timeout",
  "socket_timeout",
  "statement_cache_size",
];

/** Turns a Prisma connection URL into one that pg_dump/psql accept. */
export function toLibpqUrl(prismaUrl: string): string {
  const url = new URL(prismaUrl);
  for (const param of PRISMA_ONLY_PARAMS) url.searchParams.delete(param);
  return url.toString();
}

/** "user@host/db" for log output: never prints the password. */
export function describeDatabaseUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  return `${decodeURIComponent(url.username)}@${url.host}${url.pathname}`;
}

/** What a backup folder contains; written as manifest.json next to the CSVs. */
export type BackupManifest = {
  createdAt: string;
  /** Latest applied Prisma migration, so a restore knows which schema it needs. */
  latestMigration: string | null;
  /** In restore order (referenced tables first). */
  tables: { name: string; file: string; rows: number; columns: string[] }[];
};
