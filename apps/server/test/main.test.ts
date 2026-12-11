// Runs the real entry point in a child process: the one place tests open a port, because
// startup order, signals and exit codes can't be tested through app.inject().
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { testDatabase, UNREACHABLE_DATABASE_URL } from "./helpers/app.ts";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

type LogEntry = Record<string, unknown> & { msg?: string };

function runMain(env: Record<string, string>) {
  const child: ChildProcess = spawn(process.execPath, ["src/main.ts"], {
    cwd: SERVER_DIR,
    // Only what the test sets: nothing leaks in from the developer's shell or .env.
    env: { PATH: process.env.PATH ?? "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  onTestFinished(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  });

  const entries: LogEntry[] = [];
  const waiters: { match: (entry: LogEntry) => boolean; resolve: (entry: LogEntry) => void }[] = [];
  createInterface({ input: child.stdout as NodeJS.ReadableStream }).on("line", (line) => {
    const entry = JSON.parse(line) as LogEntry;
    entries.push(entry);
    for (const waiter of waiters.filter((w) => w.match(entry))) waiter.resolve(entry);
  });
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const exitCode = new Promise<number | null>((resolve) => child.once("exit", resolve));

  return {
    child,
    entries,
    exitCode,
    stderr: () => stderr,
    waitForLog: (match: (entry: LogEntry) => boolean) =>
      new Promise<LogEntry>((resolve) => {
        const seen = entries.find(match);
        if (seen) resolve(seen);
        else waiters.push({ match, resolve });
      }),
  };
}

describe("main.ts", () => {
  it("migrates, then listens, serves /healthz, and exits 0 on SIGTERM", async () => {
    const db = await testDatabase();
    const run = runMain({ DATABASE_URL: db.url, HOST: "127.0.0.1", PORT: "0" });

    const listening = await run.waitForLog(
      (e) => e.msg?.startsWith("Server listening at") ?? false,
    );
    const url = String(listening.msg).replace("Server listening at ", "");
    const messages = run.entries.map((e) => e.msg);
    expect(messages.indexOf("database migrated")).toBeLessThan(messages.indexOf(listening.msg));
    expect(run.entries.find((e) => e.msg === "database migrated")).toMatchObject({
      applied: ["0001_init.sql"],
    });

    expect((await fetch(`${url}/healthz`)).status).toBe(200);

    run.child.kill("SIGTERM");
    expect(await run.exitCode).toBe(0);
    expect(run.entries.find((e) => e.msg === "shutting down")).toMatchObject({ signal: "SIGTERM" });
    expect(run.entries.map((e) => e.msg)).toContain("stopped");
  });

  it("exits 1 and names the variable when DATABASE_URL is missing", async () => {
    const run = runMain({});
    expect(await run.exitCode).toBe(1);
    expect(run.stderr()).toContain("DATABASE_URL is required but not set");
  });

  it("exits 1 when Postgres is unreachable at startup", async () => {
    const run = runMain({ DATABASE_URL: UNREACHABLE_DATABASE_URL, PORT: "0" });
    expect(await run.exitCode).toBe(1);
    expect(run.entries.map((e) => e.msg)).toContain("startup failed");
  });
});
