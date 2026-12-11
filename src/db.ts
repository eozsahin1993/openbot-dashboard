import postgres from "postgres";
import type { Logger } from "./logger.ts";

export type Sql = postgres.Sql;

/** Opens a connection pool. Connections are made lazily, on the first query. */
export function createSql(databaseUrl: string, logger?: Logger): Sql {
  return postgres(databaseUrl, {
    max: 10,
    connect_timeout: 5,
    connection: { application_name: "openbot-dashboard" },
    onnotice: (notice) => logger?.debug("postgres notice", { notice: notice.message }),
  });
}
