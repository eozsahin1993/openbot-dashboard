import closeWithGrace from "close-with-grace";
import { buildApp } from "./app.ts";
import { type Config, ConfigError, loadConfig } from "./config.ts";
import { migrate } from "./lib/migrate.ts";

// Docker sends SIGKILL 10 s after SIGTERM (compose's default grace period): finish before that.
const SHUTDOWN_DELAY_MS = 8_000;

let config: Config;
try {
  config = loadConfig();
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}

const app = buildApp({ config });

try {
  await app.ready();
  const applied = await migrate(app.sql);
  app.log.info({ applied }, "database migrated");
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ err: error }, "startup failed");
  await app.close();
  process.exit(1);
}

// On SIGTERM or SIGINT: stop taking requests, let open ones finish, end the pool, exit 0.
// A second signal, or a close slower than the delay, exits 1 at once.
closeWithGrace({ delay: SHUTDOWN_DELAY_MS, logger: app.log }, async ({ signal, err }) => {
  if (err) app.log.error({ err }, "shutting down after an uncaught error");
  else app.log.info({ signal }, "shutting down");
  await app.close();
  app.log.info("stopped");
});
