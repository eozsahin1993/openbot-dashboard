import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";

const DATABASE_URL = "postgres://dashboard:change-me@localhost:5432/dashboard";

function configError(env: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error("expected loadConfig to throw a ConfigError");
}

describe("loadConfig", () => {
  it("applies defaults when only DATABASE_URL is set", () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      databaseUrl: DATABASE_URL,
      host: "0.0.0.0",
      port: 8080,
      logLevel: "info",
    });
  });

  it("reads every variable", () => {
    const config = loadConfig({
      DATABASE_URL: "postgresql://u:p@db.example:6543/app",
      HOST: "127.0.0.1",
      PORT: "9000",
      LOG_LEVEL: "debug",
    });
    expect(config).toEqual({
      databaseUrl: "postgresql://u:p@db.example:6543/app",
      host: "127.0.0.1",
      port: 9000,
      logLevel: "debug",
    });
  });

  it("names a missing DATABASE_URL and points at .env.example", () => {
    const error = configError({});
    expect(error.message).toContain("DATABASE_URL is required but not set");
    expect(error.message).toContain(".env.example");
  });

  it("treats empty values as unset", () => {
    expect(configError({ DATABASE_URL: "  " }).message).toContain(
      "DATABASE_URL is required but not set",
    );
    expect(loadConfig({ DATABASE_URL, PORT: "", LOG_LEVEL: "" })).toMatchObject({
      port: 8080,
      logLevel: "info",
    });
  });

  it("rejects a DATABASE_URL that isn't postgres, without echoing the secret in it", () => {
    const error = configError({ DATABASE_URL: "mysql://admin:s3cret-pw@db/app" });
    expect(error.message).toContain("DATABASE_URL must be a postgres:// or postgresql:// URL");
    expect(error.message).not.toContain("s3cret-pw");
  });

  it.each(["abc", "80.5", "-1", "65536"])("rejects PORT=%s", (port) => {
    expect(configError({ DATABASE_URL, PORT: port }).message).toMatch(/PORT must be/);
  });

  it("rejects an unknown LOG_LEVEL and lists the allowed ones", () => {
    expect(configError({ DATABASE_URL, LOG_LEVEL: "loud" }).message).toContain(
      "LOG_LEVEL must be one of: debug, info, warn, error, silent",
    );
  });

  it("reports every problem at once", () => {
    const { message } = configError({ PORT: "nope", LOG_LEVEL: "loud" });
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("PORT");
    expect(message).toContain("LOG_LEVEL");
  });
});
