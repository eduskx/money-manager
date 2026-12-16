// Full, read-only backup of the database in DATABASE_URL.
//
//   npm run db:backup
//
// Writes backups/<timestamp>/ (git-ignored):
//   <Table>.csv     one file per table, Postgres COPY CSV dialect, with header
//   manifest.json   row counts, columns, restore order, latest migration
//   database.dump   exact pg_dump copy (custom format), only if pg_dump is
//                   installed; the CSVs alone are already a complete backup
//
// Safety: everything runs in ONE read-only transaction (REPEATABLE READ), so
// the script cannot change data, and all tables come from the same moment.
// Restore with scripts/db-restore.ts.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Prisma, PrismaClient } from "@prisma/client";

import {
  type BackupManifest,
  describeDatabaseUrl,
  encodeCsv,
  parseCsv,
  toLibpqUrl,
} from "../src/lib/backup";
import { latestMigration, listColumns, listTablesInRestoreOrder, quoteIdent } from "./db/introspect";

loadDotEnv();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) fail("DATABASE_URL is not set (expected in .env).");

const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-").replace("T", "_");
const outDir = path.resolve("backups", stamp);

async function main() {
  console.log(`Backing up ${describeDatabaseUrl(databaseUrl!)}`);
  console.log(`Target folder: ${outDir}\n`);
  mkdirSync(outDir, { recursive: true });

  const prisma = new PrismaClient();
  try {
    const manifest = await prisma.$transaction(
      async (tx) => {
        // Must be the first statement of the transaction.
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");

        const result: BackupManifest = {
          createdAt: new Date().toISOString(),
          latestMigration: await latestMigration(tx),
          tables: [],
        };

        for (const table of await listTablesInRestoreOrder(tx)) {
          const columns = (await listColumns(tx, table)).map((c) => c.name);
          // ::text gives Postgres' own text form of every value (exact
          // decimals, ISO timestamps, enum names), which is what COPY uses.
          const select = columns.map((c) => `${quoteIdent(c)}::text`).join(", ");
          const rows = await tx.$queryRawUnsafe<{ r: (string | null)[] }[]>(
            `SELECT ARRAY[${select}] AS r FROM ${quoteIdent(table)} ORDER BY 1`,
          );
          const [{ n }] = await tx.$queryRawUnsafe<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM ${quoteIdent(table)}`,
          );
          if (n !== rows.length) fail(`${table}: read ${rows.length} rows, table has ${n}.`);

          const file = `${table}.csv`;
          writeFileSync(path.join(outDir, file), encodeCsv(columns, rows.map((row) => row.r)));
          result.tables.push({ name: table, file, rows: n, columns });
        }
        return result;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 5 * 60_000 },
    );

    writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    verifyFiles(manifest);
    printSummary(manifest);
  } finally {
    await prisma.$disconnect();
  }

  runPgDump();
}

/** Reads every CSV back and checks header and row count against the manifest. */
function verifyFiles(manifest: BackupManifest) {
  for (const table of manifest.tables) {
    const [header, ...rows] = parseCsv(readFileSync(path.join(outDir, table.file), "utf8"));
    if (header?.join(",") !== table.columns.join(",") || rows.length !== table.rows) {
      fail(`${table.file} does not match what was read from the database.`);
    }
  }
}

function printSummary(manifest: BackupManifest) {
  const width = Math.max(...manifest.tables.map((t) => t.name.length));
  for (const table of manifest.tables) {
    console.log(`  ${table.name.padEnd(width)}  ${String(table.rows).padStart(6)} rows`);
  }
  const total = manifest.tables.reduce((sum, t) => sum + t.rows, 0);
  console.log(`\nCSV backup complete and verified: ${total} rows in ${manifest.tables.length} tables.`);
  console.log(`Schema version (latest migration): ${manifest.latestMigration ?? "unknown"}\n`);
}

/** Optional exact copy. Missing or failing pg_dump is a warning, not an error. */
function runPgDump() {
  // pg_dump needs a real session, not the pooler, like `prisma migrate`.
  const url = toLibpqUrl(process.env.DIRECT_URL || databaseUrl!);
  const file = path.join(outDir, "database.dump");
  const result = spawnSync(
    "pg_dump",
    ["--format=custom", "--no-owner", "--no-privileges", `--file=${file}`, `--dbname=${url}`],
    { stdio: ["ignore", "inherit", "pipe"], encoding: "utf8" },
  );
  if (result.error) {
    console.log("pg_dump not found: skipped database.dump (optional, the CSVs are complete).");
  } else if (result.status !== 0) {
    console.warn(`pg_dump failed (optional, the CSVs are complete):\n${result.stderr.trim()}`);
  } else {
    console.log(`pg_dump written: ${file}`);
  }
}

function loadDotEnv() {
  try {
    process.loadEnvFile(".env"); // never overrides variables that are already set
  } catch {
    // No .env file: rely on the environment.
  }
}

function fail(message: string): never {
  console.error(`\nBackup FAILED: ${message}`);
  process.exit(1);
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
