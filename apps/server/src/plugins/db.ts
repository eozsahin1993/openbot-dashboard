import fp from "fastify-plugin";
import postgres, { type Sql } from "postgres";

declare module "fastify" {
  interface FastifyInstance {
    /** The Postgres pool (postgres.js). It is ended when the app closes. */
    sql: Sql;
  }
}

export interface DbOptions {
  databaseUrl: string;
}

/**
 * Opens the Postgres pool, shares it as `app.sql`, and ends it when the app closes.
 * Wrapped with fastify-plugin so the decorator is visible to every other plugin and route.
 * The pool connects lazily, on the first query, so registering it never fails on a dead database.
 */
export default fp<DbOptions>(
  async (app, { databaseUrl }) => {
    const sql = postgres(databaseUrl, {
      max: 10,
      connect_timeout: 5,
      connection: { application_name: "openbot-dashboard" },
      onnotice: (notice) => app.log.debug({ notice: notice.message }, "postgres notice"),
    });
    app.decorate("sql", sql);
    app.addHook("onClose", async () => {
      await sql.end({ timeout: 5 });
    });
  },
  { name: "db", fastify: "5.x" },
);
