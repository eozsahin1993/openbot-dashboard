import { describe, expect, it } from "vitest";
import { z } from "zod";
import { logCapture, testApp, testDatabase, UNREACHABLE_DATABASE_URL } from "./helpers/app.ts";

describe("buildApp", () => {
  it("answers unknown routes with Fastify's 404", async () => {
    const response = await testApp(UNREACHABLE_DATABASE_URL).inject({ url: "/nope" });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ statusCode: 404, error: "Not Found" });
  });

  it("validates requests with the route's zod schema", async () => {
    const app = testApp(UNREACHABLE_DATABASE_URL);
    app.get(
      "/double",
      { schema: { querystring: z.object({ n: z.coerce.number().int() }) } },
      async (request) => ({ doubled: request.query.n * 2 }),
    );

    expect((await app.inject({ url: "/double?n=21" })).json()).toEqual({ doubled: 42 });
    const rejected = await app.inject({ url: "/double?n=abc" });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({ statusCode: 400, error: "Bad Request" });
  });

  it("serializes responses through the route's zod schema, dropping unknown fields", async () => {
    const app = testApp(UNREACHABLE_DATABASE_URL);
    app.get(
      "/user",
      { schema: { response: { 200: z.object({ name: z.string() }) } } },
      // A handler that returns more than its schema allows, as a bug might.
      async () => ({ name: "Ada", passwordHash: "x" }) as { name: string },
    );

    expect((await app.inject({ url: "/user" })).json()).toEqual({ name: "Ada" });
  });

  it("hides a server error's message from the client, and logs it", async () => {
    const logs = logCapture();
    const app = testApp(UNREACHABLE_DATABASE_URL, { logLevel: "info", logStream: logs.stream });
    app.get("/boom", async () => {
      throw new Error("secret internal detail");
    });

    const response = await app.inject({ url: "/boom" });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      error: "Internal Server Error",
      message: "Internal Server Error",
    });
    expect(response.body).not.toContain("secret internal detail");

    const failure = logs.entries().find((entry) => entry.msg === "request failed");
    expect(failure).toMatchObject({ level: 50, err: { message: "secret internal detail" } });
  });

  it("logs JSON lines and redacts authorization headers, database URLs and the hostname", async () => {
    const db = await testDatabase();
    const logs = logCapture();
    const app = testApp(db.url, { logLevel: "debug", logStream: logs.stream });
    app.get("/echo", async (request) => {
      request.log.info({ headers: request.headers }, "headers seen");
      return { ok: true };
    });

    await app.inject({ url: "/echo", headers: { authorization: "Bearer secret-token" } });
    await app.inject({ url: "/healthz" });
    app.log.info({ config: { databaseUrl: db.url } }, "config loaded");
    await app.close();

    const entries = logs.entries();
    expect(entries.find((entry) => entry.msg === "headers seen")).toMatchObject({
      headers: { authorization: "[redacted]" },
    });
    expect(entries.find((entry) => entry.msg === "config loaded")).toMatchObject({
      config: { databaseUrl: "[redacted]" },
    });
    for (const entry of entries) expect(entry).not.toHaveProperty("hostname");
    const text = logs.lines.join("\n");
    expect(text).not.toContain("secret-token");
    expect(text).not.toContain(db.url);
  });
});
