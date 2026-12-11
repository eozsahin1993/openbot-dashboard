import { randomUUID } from "node:crypto";
import postgres from "postgres";
import type { Sql } from "../../src/db.ts";

/** The server tests run against. `npm run db:up` starts one at this default address. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:55432/postgres";

export interface TestDatabase {
  /** URL of the new database, for code that opens its own pool. */
  url: string;
  sql: Sql;
  /** Drops the database. Safe to call more than once. */
  drop(): Promise<void>;
}

/** Creates an empty database, so each test gets a clean schema and files can run in parallel. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: false });
  await admin.unsafe(`create database ${name}`);

  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const sql = postgres(url.href, { max: 4, onnotice: false });

  let dropped: Promise<void> | undefined;
  return {
    url: url.href,
    sql,
    drop() {
      dropped ??= (async () => {
        await sql.end({ timeout: 1 });
        await admin.unsafe(`drop database if exists ${name} with (force)`);
        await admin.end();
      })();
      return dropped;
    },
  };
}
