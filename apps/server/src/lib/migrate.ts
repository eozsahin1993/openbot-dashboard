import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";

/** The server's migrations folder: two levels up from both src/lib/ and dist/lib/. */
export const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations/", import.meta.url));

const FILE_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;

// Any constant works, as long as every instance of the app uses the same one.
const LOCK_ID = 4_126_202_601;

export class MigrationError extends Error {
  override name = "MigrationError";
}

interface Migration {
  name: string;
  text: string;
  checksum: string;
}

/**
 * Applies the pending `NNNN_name.sql` files in `dir`, in file-name order, and returns their names.
 *
 * - All pending files run in one transaction: if one fails, none of them is applied.
 * - An advisory lock makes concurrent runs (two app instances starting at once) safe.
 * - Changing a file after it was applied is an error: add a new file instead.
 * - Files must not contain BEGIN or COMMIT; the runner owns the transaction.
 */
export async function migrate(sql: Sql, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const migrations = await readMigrations(dir);
  return sql.begin(async (tx) => {
    await tx.unsafe(`select pg_advisory_xact_lock(${LOCK_ID})`);
    await tx`
      create table if not exists schema_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )`;
    const rows = await tx<{ name: string; checksum: string }[]>`
      select name, checksum from schema_migrations`;
    const applied = new Map(rows.map((row) => [row.name, row.checksum]));

    const ran: string[] = [];
    for (const migration of migrations) {
      const checksum = applied.get(migration.name);
      if (checksum === migration.checksum) continue;
      if (checksum !== undefined) {
        throw new MigrationError(
          `${migration.name} changed after it was applied. Undo the edit and add a new migration instead.`,
        );
      }
      try {
        await tx.unsafe(migration.text);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new MigrationError(`${migration.name} failed: ${reason}`, { cause: error });
      }
      await tx`
        insert into schema_migrations (name, checksum)
        values (${migration.name}, ${migration.checksum})`;
      ran.push(migration.name);
    }
    return ran;
  });
}

async function readMigrations(dir: string): Promise<Migration[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const numbers = new Set<string>();
  for (const name of names) {
    const number = FILE_NAME.exec(name)?.[1];
    if (number === undefined) {
      throw new MigrationError(`${name}: migration files must be named like 0001_short_name.sql`);
    }
    if (numbers.has(number)) {
      throw new MigrationError(`${name}: another migration already uses number ${number}`);
    }
    numbers.add(number);
  }
  return Promise.all(
    names.map(async (name) => {
      const text = await readFile(join(dir, name), "utf8");
      return { name, text, checksum: createHash("sha256").update(text).digest("hex") };
    }),
  );
}
