import { Hono } from "hono";
import type { Sql } from "./db.ts";
import type { Logger } from "./logger.ts";

export interface AppDeps {
  sql: Sql;
  logger: Logger;
  /** How long /healthz waits for Postgres before it reports the database as down. */
  healthTimeoutMs?: number;
}

export function createApp({ sql, logger, healthTimeoutMs = 2_000 }: AppDeps): Hono {
  const app = new Hono();

  app.get("/healthz", async (c) => {
    const error = await pingDatabase(sql, healthTimeoutMs);
    if (error === undefined) return c.json({ status: "ok" });
    logger.warn("health check failed: database unreachable", { err: error });
    return c.json({ status: "unavailable", reason: "database unreachable" }, 503);
  });

  app.notFound((c) => c.json({ error: "not found" }, 404));

  app.onError((error, c) => {
    logger.error("request failed", { method: c.req.method, path: c.req.path, err: error });
    return c.json({ error: "internal server error" }, 500);
  });

  return app;
}

/** Resolves to undefined when Postgres answers in time, or to the reason it did not. */
async function pingDatabase(sql: Sql, timeoutMs: number): Promise<Error | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<Error>((resolve) => {
    timer = setTimeout(() => resolve(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
  });
  const query = sql`select 1`.then(
    () => undefined,
    (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
  );
  try {
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
