import { afterEach, describe, expect, it } from "vitest";
import type { Config } from "../src/config.ts";
import { createLogger } from "../src/logger.ts";
import { type RunningServer, startServer } from "../src/server.ts";
import { createTestDatabase, type TestDatabase } from "./helpers/db.ts";

const logger = createLogger("silent");

function config(databaseUrl: string): Config {
  return { databaseUrl, host: "127.0.0.1", port: 0, logLevel: "silent" };
}

let db: TestDatabase | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.stop();
  await db?.drop();
  server = undefined;
  db = undefined;
});

describe("startServer", () => {
  it("migrates the database, serves /healthz, and stops cleanly", async () => {
    db = await createTestDatabase();
    server = await startServer(config(db.url), logger);

    const [row] = await db.sql<{ name: string }[]>`select name from schema_migrations`;
    expect(row?.name).toBe("0001_init.sql");

    const url = `http://127.0.0.1:${server.port}/healthz`;
    expect((await fetch(url)).status).toBe(200);

    await server.stop();
    server = undefined;
    await expect(fetch(url)).rejects.toThrow();
  });

  it("fails to start when Postgres is unreachable", async () => {
    await expect(
      startServer(config("postgres://postgres:postgres@127.0.0.1:1/postgres"), logger),
    ).rejects.toThrow();
  });
});
