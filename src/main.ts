import { ConfigError, loadConfig } from "./config.ts";
import { createLogger } from "./logger.ts";
import { startServer } from "./server.ts";

// Under docker compose's default 10 s stop grace period, so we exit before a SIGKILL.
const SHUTDOWN_TIMEOUT_MS = 8_000;

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig();
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}

const logger = createLogger(config.logLevel);

let server: Awaited<ReturnType<typeof startServer>>;
try {
  server = await startServer(config, logger);
} catch (error) {
  logger.error("startup failed", { err: error });
  process.exit(1);
}
logger.info("listening", { host: config.host, port: server.port });

let stopping = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) {
    logger.warn("second signal received, exiting now", { signal });
    process.exit(1);
  }
  stopping = true;
  logger.info("shutting down", { signal });
  setTimeout(() => {
    logger.error("shutdown timed out, exiting");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  try {
    await server.stop();
    logger.info("stopped");
    process.exit(0);
  } catch (error) {
    logger.error("shutdown failed", { err: error });
    process.exit(1);
  }
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => void shutdown(signal));
}
