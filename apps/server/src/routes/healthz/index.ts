import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Sql } from "postgres";
import { z } from "zod";

const Healthy = z.object({ status: z.literal("ok") }).describe("Postgres answered in time.");
const Unavailable = z
  .object({
    status: z.literal("unavailable"),
    reason: z.string().describe("Why the check failed."),
  })
  .describe("Postgres did not answer in time.");

export interface HealthzOptions {
  /** How long to wait for Postgres before reporting it down. */
  timeoutMs?: number;
}

/** GET /healthz: 200 when Postgres answers in time, 503 when it does not. */
const healthz: FastifyPluginAsyncZod<HealthzOptions> = async (app, { timeoutMs = 2_000 }) => {
  // Docker calls this every 10 s: log at warn, which skips the per-request info lines,
  // unless the app is set quieter than that.
  const quieter = ["error", "fatal", "silent"] as const;
  const logLevel = quieter.find((level) => level === app.log.level) ?? "warn";

  app.get(
    "/",
    {
      // Register /healthz only, not also /healthz/.
      prefixTrailingSlash: "no-slash",
      logLevel,
      schema: {
        summary: "Health check",
        description: `200 when Postgres answers within ${timeoutMs} ms, 503 when it does not.`,
        tags: ["ops"],
        response: { 200: Healthy, 503: Unavailable },
      },
    },
    async (request, reply) => {
      const error = await pingDatabase(app.sql, timeoutMs);
      if (error === undefined) return { status: "ok" as const };
      request.log.warn({ err: error }, "health check failed: database unreachable");
      return reply.code(503).send({ status: "unavailable", reason: "database unreachable" });
    },
  );
};

export default healthz;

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
