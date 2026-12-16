// Reads the table layout straight from Postgres, so the backup and restore
// scripts follow the schema on their own: a new model or column needs no
// change here.
import type { Prisma } from "@prisma/client";

import { sortTablesByDependencies } from "../../src/lib/backup";

/** Works with the client itself and inside an interactive transaction. */
type Db = Pick<Prisma.TransactionClient, "$queryRawUnsafe">;

export type Column = { name: string; type: string };

/** All base tables of the current schema, referenced tables first. */
export async function listTablesInRestoreOrder(db: Db): Promise<string[]> {
  const tables = await db.$queryRawUnsafe<{ name: string }[]>(
    `SELECT table_name AS name
       FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`,
  );
  const dependencies = await db.$queryRawUnsafe<{ table: string; references: string }[]>(
    `SELECT cl.relname AS "table", ref.relname AS "references"
       FROM pg_constraint co
       JOIN pg_class cl ON cl.oid = co.conrelid
       JOIN pg_class ref ON ref.oid = co.confrelid
       JOIN pg_namespace n ON n.oid = cl.relnamespace
      WHERE co.contype = 'f' AND n.nspname = current_schema()`,
  );
  return sortTablesByDependencies(
    tables.map((t) => t.name),
    dependencies,
  );
}

/** Columns in table order, with their full SQL type (e.g. numeric(12,2)). */
export async function listColumns(db: Db, table: string): Promise<Column[]> {
  return db.$queryRawUnsafe<Column[]>(
    `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND c.relname = $1
        AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attnum`,
    table,
  );
}

/** Latest applied Prisma migration, or null if the table does not exist. */
export async function latestMigration(db: Db): Promise<string | null> {
  const exists = await db.$queryRawUnsafe<{ ok: boolean }[]>(
    `SELECT to_regclass('_prisma_migrations') IS NOT NULL AS ok`,
  );
  if (!exists[0]?.ok) return null;
  const latest = await db.$queryRawUnsafe<{ name: string }[]>(
    `SELECT migration_name AS name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      ORDER BY migration_name DESC LIMIT 1`,
  );
  return latest[0]?.name ?? null;
}

/** Double-quotes an identifier for SQL ("Entry", "monthId"). */
export function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
