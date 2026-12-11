import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MigrationError, migrate } from "../../src/lib/migrate.ts";
import { createTestDatabase, type TestDatabase } from "../helpers/db.ts";

let db: TestDatabase;
let dir: string;

beforeEach(async () => {
  db = await createTestDatabase();
  dir = await mkdtemp(join(tmpdir(), "migrations-"));
});

afterEach(async () => {
  await db.drop();
  await rm(dir, { recursive: true, force: true });
});

async function addFile(name: string, text: string): Promise<void> {
  await writeFile(join(dir, name), text);
}

async function tableExists(name: string): Promise<boolean> {
  const [row] = await db.sql<
    { exists: boolean }[]
  >`select to_regclass(${name}) is not null as exists`;
  return row?.exists ?? false;
}

async function appliedNames(): Promise<string[]> {
  const rows = await db.sql<{ name: string }[]>`select name from schema_migrations order by name`;
  return rows.map((row) => row.name);
}

describe("migrate", () => {
  it("applies the files in name order and records them", async () => {
    await addFile("0002_fill.sql", "insert into notes (body) values ('hello');");
    await addFile("0001_notes.sql", "create table notes (body text not null);");

    expect(await migrate(db.sql, dir)).toEqual(["0001_notes.sql", "0002_fill.sql"]);
    expect(await appliedNames()).toEqual(["0001_notes.sql", "0002_fill.sql"]);
    expect(await db.sql`select body from notes`).toEqual([{ body: "hello" }]);
  });

  it("runs several statements from one file", async () => {
    await addFile("0001_two.sql", "create table a (id int);\ncreate table b (id int);\n");
    await migrate(db.sql, dir);
    expect(await tableExists("a")).toBe(true);
    expect(await tableExists("b")).toBe(true);
  });

  it("does nothing on a second run, and only applies files added since", async () => {
    await addFile("0001_a.sql", "create table a (id int);");
    expect(await migrate(db.sql, dir)).toEqual(["0001_a.sql"]);
    expect(await migrate(db.sql, dir)).toEqual([]);

    await addFile("0002_b.sql", "create table b (id int);");
    expect(await migrate(db.sql, dir)).toEqual(["0002_b.sql"]);
    expect(await appliedNames()).toEqual(["0001_a.sql", "0002_b.sql"]);
  });

  it("applies nothing when one file fails, and names the file", async () => {
    await addFile("0001_a.sql", "create table a (id int);");
    await addFile("0002_broken.sql", "create tabel b (id int);");

    const run = migrate(db.sql, dir);
    await expect(run).rejects.toBeInstanceOf(MigrationError);
    await expect(run).rejects.toThrow(/0002_broken\.sql failed: syntax error/);
    expect(await tableExists("a")).toBe(false);
    expect(await tableExists("schema_migrations")).toBe(false);
  });

  it("refuses to run when an applied file was edited", async () => {
    await addFile("0001_a.sql", "create table a (id int);");
    await migrate(db.sql, dir);
    await addFile("0001_a.sql", "create table a (id bigint);");

    await expect(migrate(db.sql, dir)).rejects.toThrow(/0001_a\.sql changed after it was applied/);
  });

  it("rejects badly named files and reused numbers", async () => {
    await addFile("1_a.sql", "select 1;");
    await expect(migrate(db.sql, dir)).rejects.toThrow(/1_a\.sql: migration files must be named/);

    await rm(join(dir, "1_a.sql"));
    await addFile("0001_a.sql", "select 1;");
    await addFile("0001_b.sql", "select 1;");
    await expect(migrate(db.sql, dir)).rejects.toThrow(/0001_b\.sql: .* already uses number 0001/);
  });

  it("ignores files that aren't .sql", async () => {
    await addFile("README.md", "notes");
    await addFile("0001_a.sql", "create table a (id int);");
    expect(await migrate(db.sql, dir)).toEqual(["0001_a.sql"]);
  });

  it("applies each file once when two instances start at the same time", async () => {
    await addFile("0001_a.sql", "create table a (id int);");
    await addFile("0002_b.sql", "insert into a values (1);");

    const runs = await Promise.all([migrate(db.sql, dir), migrate(db.sql, dir)]);
    expect(runs.flat().sort()).toEqual(["0001_a.sql", "0002_b.sql"]);
    expect(await db.sql`select id from a`).toEqual([{ id: 1 }]);
  });

  it("applies the repo's own migrations", async () => {
    expect(await migrate(db.sql)).toContain("0001_init.sql");
    expect(await migrate(db.sql)).toEqual([]);
  });
});
