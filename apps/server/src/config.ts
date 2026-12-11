import { z } from "zod";

export const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Config {
  databaseUrl: string;
  host: string;
  port: number;
  logLevel: LogLevel;
}

/** Thrown when the environment is missing a variable or has an invalid one. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

const required = (what: string) => ({
  error: (issue: { input: unknown }) =>
    issue.input === undefined ? "is required but not set" : `must be ${what}`,
});

const envSchema = z.object({
  DATABASE_URL: z
    .string(required("a string"))
    .refine((value) => /^postgres(ql)?:\/\//.test(value) && URL.canParse(value), {
      message: "must be a postgres:// or postgresql:// URL",
    }),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce
    .number({ error: "must be a whole number" })
    .int("must be a whole number")
    .min(0, "must be between 0 and 65535")
    .max(65535, "must be between 0 and 65535")
    .default(8080),
  LOG_LEVEL: z
    .enum(LOG_LEVELS, { error: `must be one of: ${LOG_LEVELS.join(", ")}` })
    .default("info"),
});

/**
 * Reads and validates the app's settings from environment variables.
 * An empty value counts as unset, so `PORT=` in a .env file falls back to the default.
 * Error messages name the variable but never echo its value, which may be a secret.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const present = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ""),
  );
  const result = envSchema.safeParse(present);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  - ${issue.path.join(".")} ${issue.message}`,
    );
    throw new ConfigError(
      `Invalid configuration in environment variables:\n${problems.join("\n")}\n` +
        "See .env.example for every variable and an example value.",
    );
  }
  const { DATABASE_URL, HOST, PORT, LOG_LEVEL } = result.data;
  return { databaseUrl: DATABASE_URL, host: HOST, port: PORT, logLevel: LOG_LEVEL };
}
