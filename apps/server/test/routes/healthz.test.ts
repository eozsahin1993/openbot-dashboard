import { createServer, type Socket } from "node:net";
import { describe, expect, it, onTestFinished } from "vitest";
import { logCapture, testApp, testDatabase, UNREACHABLE_DATABASE_URL } from "../helpers/app.ts";

/** A TCP server that accepts connections and never answers, like a hung Postgres. */
async function silentServerPort(): Promise<number> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => sockets.add(socket));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(async () => {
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
    const response = await testApp(db.url).inject({ method: "GET", url: "/healthz" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("answers 503 when nothing listens at the database address", async () => {
    const response = await testApp(UNREACHABLE_DATABASE_URL).inject({ url: "/healthz" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: "unavailable", reason: "database unreachable" });
  });

  it("answers 503 once the database goes away under a running app", async () => {
    const db = await testDatabase();
    const app = testApp(db.url);
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(200);

    await db.drop();
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(503);
  });

  it("answers 503 within the timeout when Postgres hangs", async () => {
    const port = await silentServerPort();
    const app = testApp(`postgres://postgres:postgres@127.0.0.1:${port}/postgres`, {
      healthTimeoutMs: 200,
    });

    const started = performance.now();
    const response = await app.inject({ url: "/healthz" });
    expect(response.statusCode).toBe(503);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("logs a failed check as a warning, without the per-request info lines", async () => {
    const logs = logCapture();
    const app = testApp(UNREACHABLE_DATABASE_URL, { logLevel: "info", logStream: logs.stream });
    await app.inject({ url: "/healthz" });

    expect(logs.entries().map((entry) => entry.msg)).toEqual([
      "health check failed: database unreachable",
    ]);
  });

  it("logs nothing when the app logs only errors", async () => {
    const logs = logCapture();
    const app = testApp(UNREACHABLE_DATABASE_URL, { logLevel: "error", logStream: logs.stream });
    await app.inject({ url: "/healthz" });

    expect(logs.lines).toEqual([]);
  });

  it("is served at /healthz only, not /healthz/", async () => {
    const response = await testApp(UNREACHABLE_DATABASE_URL).inject({ url: "/healthz/" });
    expect(response.statusCode).toBe(404);
  });
});
