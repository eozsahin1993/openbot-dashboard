import type { LogLevel } from "./config.ts";

type Fields = Record<string, unknown>;
type Method = (message: string, fields?: Fields) => void;

export interface Logger {
  debug: Method;
  info: Method;
  warn: Method;
  error: Method;
}

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/** A logger that writes one JSON object per line, which `docker compose logs` shows as is. */
export function createLogger(
  level: LogLevel,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const method =
    (at: Exclude<LogLevel, "silent">): Method =>
    (message, fields = {}) => {
      if (RANK[at] < RANK[level]) return;
      const entry = { time: new Date().toISOString(), level: at, msg: message, ...fields };
      write(
        JSON.stringify(entry, (_key, value) =>
          value instanceof Error ? errorFields(value) : value,
        ),
      );
    };
  return {
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
  };
}

function errorFields(error: Error): Fields {
  const code = (error as { code?: unknown }).code;
  return { name: error.name, message: error.message, ...(code === undefined ? {} : { code }) };
}
