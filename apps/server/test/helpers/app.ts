import { onTestFinished } from "vitest";
import { type AppDeps, buildApp } from "../../src/app.ts";
import type { LogLevel } from "../../src/config.ts";
import { createTestDatabase, type TestDatabase } from "./db.ts";

/** Nothing listens on port 1, so connections to it are refused at once: a "Postgres is down". */
export const UNREACHABLE_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:1/postgres";

export interface TestAppOptions extends Omit<AppDeps, "config"> {
  logLevel?: LogLevel;
}

/** Builds an app for one test, silent by default, and closes it (ending its pool) afterwards. */
export function testApp(
  databaseUrl: string,
  { logLevel = "silent", ...deps }: TestAppOptions = {},
) {
  const app = buildApp({ config: { databaseUrl, logLevel }, ...deps });
  onTestFinished(() => app.close());
  return app;
}

/** An empty database for one test, dropped afterwards. */
export async function testDatabase(): Promise<TestDatabase> {
  const db = await createTestDatabase();
  onTestFinished(() => db.drop());
  return db;
}

/** Collects the JSON log lines an app writes. */
export function logCapture() {
  const lines: string[] = [];
  return {
    stream: { write: (line: string) => void lines.push(line) },
    lines,
    entries: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
