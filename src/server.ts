import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import type { Config } from "./config.ts";
import { createSql } from "./db.ts";
import type { Logger } from "./logger.ts";
import { MIGRATIONS_DIR, migrate } from "./migrate.ts";

export interface RunningServer {
  /** The port the server listens on; differs from config.port when that is 0. */
  port: number;
  /** Stops taking new connections, lets open requests finish, then closes the database pool. */
  stop(): Promise<void>;
}

export interface StartOptions {
  migrationsDir?: string;
  /** How long stop() waits for open requests before it closes their connections. */
  drainTimeoutMs?: number;
}

/** Connects to Postgres, applies pending migrations, then starts the HTTP server. */
export async function startServer(
  config: Config,
  logger: Logger,
  { migrationsDir = MIGRATIONS_DIR, drainTimeoutMs = 5_000 }: StartOptions = {},
): Promise<RunningServer> {
  const sql = createSql(config.databaseUrl, logger);
  let listening: Awaited<ReturnType<typeof listen>>;
  try {
    const applied = await migrate(sql, migrationsDir);
    logger.info("database migrated", { applied });
    listening = await listen(createApp({ sql, logger }).fetch, config.host, config.port);
  } catch (error) {
    await sql.end({ timeout: 1 });
    throw error;
  }

  const { server, port } = listening;
  return {
    port,
    async stop() {
      await close(server, drainTimeoutMs);
      await sql.end({ timeout: 5 });
    },
  };
}

function listen(
  fetch: (request: Request) => Response | Promise<Response>,
  hostname: string,
  port: number,
): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    // serve() makes a plain node:http server, since no other createServer is passed.
    const server = serve({ fetch, hostname, port }, (info) => {
      server.off("error", reject);
      resolve({ server, port: info.port });
    }) as Server;
    server.once("error", reject);
  });
}

function close(server: Server, drainTimeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => server.closeAllConnections(), drainTimeoutMs);
    server.close((error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    });
    server.closeIdleConnections();
  });
}
