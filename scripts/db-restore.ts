// Loads a backup made by scripts/db-backup.ts into an EMPTY database.
//
//   RESTORE_DATABASE_URL=postgresql://... npm run db:restore -- backups/<timestamp>
//
// The target is read ONLY from RESTORE_DATABASE_URL, never from DATABASE_URL,
// so a restore cannot hit the production database by accident. The target must
// already have the schema (run `prisma migrate deploy` against it first) and
// every table must be empty, otherwise the script stops before writing.
// All inserts run in one transaction: either everything lands or nothing.
// Restoring INTO production is a deliberate, separate decision: this script is
// meant for a fresh database (new provider, scratch copy, disaster recovery).
import { readFileSync } from "node:fs";
import path from "node:path";

import { Prisma, PrismaClient } from "@prisma/client";

import { type BackupManifest, describeDatabaseUrl, parseCsv } from "../src/lib/backup";
import { latestMigration, listColumns, listTablesInRestoreOrder, quoteIdent } from "./db/introspect";

/** Prisma's own bookkeeping; `prisma migrate deploy` already filled it. */
const SKIPPED_TABLES = new Set(["_prisma_migrations"]);
const BATCH_SIZE = 500;

const backupDir = process.argv[2];
const targetUrl = process.env.RESTORE_DATABASE_URL;
if (!backupDir) fail("Pass the backup folder, e.g. npm run db:restore -- backups/2026-12-16_15-30-00");
if (!targetUrl) fail("Set RESTORE_DATABASE_URL to the EMPTY target database.");

async function main() {
  const manifest = JSON.parse(
    readFileSync(path.join(backupDir!, "manifest.json"), "utf8"),
  ) as BackupManifest;
  console.log(`Restoring ${backupDir} (from ${manifest.createdAt})`);
  console.log(`into ${describeDatabaseUrl(targetUrl!)}\n`);

  const prisma = new PrismaClient({ datasourceUrl: targetUrl });
  try {
    await checkTarget(prisma, manifest);
    await prisma.$transaction(
      async (tx) => {
        for (const table of manifest.tables) {
          if (SKIPPED_TABLES.has(table.name)) continue;
          await restoreTable(tx, backupDir!, table);
        }
      },
      { timeout: 10 * 60_000, maxWait: 30_000 },
    );
    await verifyCounts(prisma, manifest);
  } finally {
    await prisma.$disconnect();
  }
}

/** Same schema version, and nothing in the tables we are about to fill. */
async function checkTarget(prisma: PrismaClient, manifest: BackupManifest) {
  const targetMigration = await latestMigration(prisma);
  if (targetMigration !== manifest.latestMigration) {
    fail(
      `Schema mismatch: backup is at migration ${manifest.latestMigration}, ` +
        `target at ${targetMigration ?? "none"}. Run \`prisma migrate deploy\` on the target first.`,
    );
  }
  const targetTables = new Set(await listTablesInRestoreOrder(prisma));
  for (const table of manifest.tables) {
    if (SKIPPED_TABLES.has(table.name)) continue;
    if (!targetTables.has(table.name)) fail(`Target has no table ${table.name}.`);
    const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${quoteIdent(table.name)}`,
    );
    if (n > 0) fail(`Target table ${table.name} is not empty (${n} rows). Nothing was written.`);
  }
}

async function restoreTable(
  tx: Prisma.TransactionClient,
  dir: string,
  table: BackupManifest["tables"][number],
) {
  const [header, ...rows] = parseCsv(readFileSync(path.join(dir, table.file), "utf8"));
  if (header?.join(",") !== table.columns.join(",") || rows.length !== table.rows) {
    throw new Error(`${table.file} does not match manifest.json (edited or truncated?).`);
  }

  // Cast every value from text to the target column's real type, so enums,
  // decimals and timestamps come back exactly as they were.
  const types = new Map((await listColumns(tx, table.name)).map((c) => [c.name, c.type]));
  const casts = table.columns.map((column) => {
    const type = types.get(column);
    if (!type) throw new Error(`Target table ${table.name} has no column ${column}.`);
    return type;
  });
  const columnList = table.columns.map(quoteIdent).join(", ");

  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const batch = rows.slice(start, start + BATCH_SIZE);
    const values = batch.map((_, r) => {
      const fields = casts.map((type, c) => `$${r * casts.length + c + 1}::text::${type}`);
      return `(${fields.join(", ")})`;
    });
    await tx.$executeRawUnsafe(
      `INSERT INTO ${quoteIdent(table.name)} (${columnList}) VALUES ${values.join(", ")}`,
      ...batch.flat(),
    );
  }
  console.log(`  ${table.name}: ${rows.length} rows`);
}

async function verifyCounts(prisma: PrismaClient, manifest: BackupManifest) {
  for (const table of manifest.tables) {
    if (SKIPPED_TABLES.has(table.name)) continue;
    const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${quoteIdent(table.name)}`,
    );
    if (n !== table.rows) fail(`${table.name}: expected ${table.rows} rows, found ${n}.`);
  }
  console.log("\nRestore complete: row counts match the backup.");
}

function fail(message: string): never {
  console.error(`\nRestore FAILED: ${message}`);
  process.exit(1);
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
