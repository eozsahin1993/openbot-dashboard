import postgres from "postgres";
import { TEST_DATABASE_URL } from "./helpers/db.ts";

/** Fails the run up front, with a hint, when the test Postgres isn't running. */
export async function setup(): Promise<void> {
  const sql = postgres(TEST_DATABASE_URL, { max: 1, connect_timeout: 3, onnotice: false });
  try {
    await sql`select 1`;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const { host } = new URL(TEST_DATABASE_URL);
    throw new Error(
      `The tests need Postgres at ${host}, but it did not answer (${reason}).\n` +
        "Start it with `npm run db:up`, or point TEST_DATABASE_URL at another server.",
    );
  } finally {
    await sql.end({ timeout: 1 });
  }
}
