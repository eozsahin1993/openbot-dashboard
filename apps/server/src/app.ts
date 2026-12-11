import { STATUS_CODES } from "node:http";
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from "fastify";
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { Config } from "./config.ts";
import db from "./plugins/db.ts";
import swagger from "./plugins/swagger.ts";
import healthz from "./routes/healthz/index.ts";

export interface AppDeps {
  config: Pick<Config, "databaseUrl" | "logLevel">;
  /** Where log lines go. Defaults to stdout; tests pass a stream to read them. */
  logStream?: { write(line: string): void };
  /** How long /healthz waits for Postgres before reporting it down. */
  healthTimeoutMs?: number;
}

/** Log fields that are always replaced with "[redacted]", wherever a log call puts them. */
export const REDACTED_LOG_PATHS = [
  "headers.authorization",
  "*.headers.authorization",
  "databaseUrl",
  "*.databaseUrl",
  "DATABASE_URL",
  "*.DATABASE_URL",
];

/**
 * Builds the app without starting it: infrastructure plugins first, then the route groups.
 * Call `app.ready()` or `app.listen()` next; `app.close()` stops it and ends the database pool.
 */
export function buildApp({ config, logStream, healthTimeoutMs }: AppDeps) {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      // No hostname: logs get pasted into public issues, and it would name the machine.
      base: { pid: process.pid },
      redact: { paths: REDACTED_LOG_PATHS, censor: "[redacted]" },
      ...(logStream ? { stream: logStream } : {}),
    },
  }).withTypeProvider<ZodTypeProvider>();

  // Every route declares zod schemas; these compile them for validation and serialization.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(handleError);

  // plugins/: swagger first, so it sees every route registered after it.
  app.register(swagger);
  app.register(db, { databaseUrl: config.databaseUrl });

  // routes/: one plugin per folder, and the folder name is the URL prefix.
  app.register(healthz, { prefix: "/healthz", timeoutMs: healthTimeoutMs });

  return app;
}

export type App = ReturnType<typeof buildApp>;

/** Keeps Fastify's error shape, but never sends a server error's message to the client. */
function handleError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  const statusCode =
    error.statusCode !== undefined && error.statusCode >= 400 ? error.statusCode : 500;
  if (statusCode >= 500) {
    request.log.error({ err: error }, "request failed");
    return reply
      .code(500)
      .send({ statusCode: 500, error: "Internal Server Error", message: "Internal Server Error" });
  }
  request.log.info({ err: error }, "request rejected");
  return reply
    .code(statusCode)
    .send({ statusCode, error: STATUS_CODES[statusCode] ?? "Error", message: error.message });
}
