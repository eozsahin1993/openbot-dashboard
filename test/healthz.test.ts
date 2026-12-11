import { createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { createSql, type Sql } from "../src/db.ts";
import { createLogger } from "../src/logger.ts";
import { createTestDatabase, type TestDatabase } from "./helpers/db.ts";

const logger = createLogger("silent");
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function testDatabase(): Promise<TestDatabase> {
  const db = await createTestDatabase();
  cleanups.push(() => db.drop());
  return db;
}

function client(url: string): Sql {
  const sql = createSql(url);
  cleanups.push(() => sql.end({ timeout: 0 }));
  return sql;
}

/** A TCP server that accepts connections and never answers, like a hung Postgres. */
async function silentServer(): Promise<number> {
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => sockets.add(socket));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("GET /healthz", () => {
  it("answers 200 when Postgres answers", async () => {
    const db = await testDatabase();
    const app = createApp({ sql: client(db.url), logger });

    const response = await app.request("/healthz");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("answers 503 when nothing listens at the database address", async () => {
    // Port 1 is reserved and closed, so the connection is refused at once.
    const app = createApp({
      sql: client("postgres://postgres:postgres@127.0.0.1:1/postgres"),
      logger,
    });

    const response = await app.request("/healthz");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "unavailable",
      reason: "database unreachable",
    });
  });

  it("answers 503 once the database goes away under a running app", async () => {
    const db = await testDatabase();
    const app = createApp({ sql: client(db.url), logger });
    expect((await app.request("/healthz")).status).toBe(200);

    await db.drop();
    expect((await app.request("/healthz")).status).toBe(503);
  });

  it("answers 503 within the timeout when Postgres hangs", async () => {
    const port = await silentServer();
    const app = createApp({
      sql: client(`postgres://postgres:postgres@127.0.0.1:${port}/postgres`),
      logger,
      healthTimeoutMs: 200,
    });

    const started = performance.now();
    const response = await app.request("/healthz");
    expect(response.status).toBe(503);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("answers 404 with JSON for unknown paths", async () => {
    const app = createApp({
      sql: client("postgres://postgres:postgres@127.0.0.1:1/postgres"),
      logger,
    });
    const response = await app.request("/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not found" });
  });
});
