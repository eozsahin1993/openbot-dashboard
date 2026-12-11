import { describe, expect, it } from "vitest";
import { testApp, testDatabase, UNREACHABLE_DATABASE_URL } from "../helpers/app.ts";

describe("db plugin", () => {
  it("shares the Postgres pool as app.sql", async () => {
    const db = await testDatabase();
    const app = testApp(db.url);
    await app.ready();

    expect(await app.sql`select 1 as one`).toEqual([{ one: 1 }]);
  });

  it("ends the pool when the app closes", async () => {
    const db = await testDatabase();
    const app = testApp(db.url);
    await app.ready();
    await app.sql`select 1`;

    await app.close();
    await expect(app.sql`select 1`).rejects.toThrow();
  });

  it("starts without a reachable database, because the pool connects lazily", async () => {
    await expect(testApp(UNREACHABLE_DATABASE_URL).ready()).resolves.toBeDefined();
  });
});
