import { AsyncLocalStorage } from "node:async_hooks";
import { pino, type DestinationStream, type Logger, type LoggerOptions } from "pino";

const isTest = process.env.NODE_ENV === "test";

function defaultLevel(): string {
  return process.env.LOG_LEVEL?.trim() || (isTest ? "silent" : "info");
}

/**
 * Fields that must never reach Loki. Stream URLs are signed and query strings
 * are therefore never logged (the request log only carries the path), but
 * error and provider payloads can still carry URLs, headers and tokens.
 */
const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['x-api-key']",
  "res.headers['set-cookie']",
  "*.authorization",
  "*.cookie",
  "*.apiKey",
  "*.api_key",
  "*.password",
  "*.secret",
  "*.token",
  "*.url",
  "*.m3u8",
  "*.embedUrl",
  "*.referer",
  "url",
  "token",
  "api_key",
  "password",
  "secret",
  "headers.authorization",
  "headers.cookie",
];

function loggerOptions(level: string): LoggerOptions {
  return {
    level,
    base: {
      service: "anveshna-api",
      env: process.env.DEPLOYMENT_ENV ?? process.env.NODE_ENV ?? "development",
      version: process.env.APP_VERSION ?? "2.0.0",
    },
    // Grafana maps a string level; pino's default numeric level (30, 40, 50)
    // shows up as UNK.
    formatters: {
      level(label) {
        return { level: label };
      },
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
  };
}

function prettyEnabled(): boolean {
  if (isTest) return false;
  if (process.env.LOG_PRETTY === "1") return true;
  if (process.env.LOG_PRETTY === "0") return false;
  return process.env.NODE_ENV !== "production";
}

export type CreateLoggerOptions = {
  level?: string;
  /** Test hook: write to this stream instead of stdout. */
  destination?: DestinationStream;
};

/**
 * Build a logger. pino's worker-thread `transport` cannot resolve modules under
 * Bun, so development pretty-printing uses the synchronous pino-pretty stream.
 */
export async function createLogger(
  options: CreateLoggerOptions = {},
): Promise<Logger> {
  const level = options.level ?? defaultLevel();

  if (options.destination) {
    return pino(loggerOptions(level), options.destination);
  }

  if (prettyEnabled()) {
    try {
      const { default: pretty } = await import("pino-pretty");
      return pino(
        loggerOptions(level),
        pretty({
          colorize: true,
          translateTime: "SYS:standard",
          ignore: "pid,hostname,service",
        }),
      );
    } catch {
      // pino-pretty is a devDependency; fall back to JSON if it is absent.
    }
  }

  return pino(loggerOptions(level));
}

export const rootLogger = await createLogger();

type RequestLogContext = {
  requestId: string;
  logger: Logger;
  cacheStatus?: "hit" | "miss" | "error" | "bypass";
};

/**
 * Carries the request-scoped logger to providers and the cache without
 * threading a logger parameter through every service signature.
 */
const requestStorage = new AsyncLocalStorage<RequestLogContext>();

export function runWithRequestLog<T>(
  context: RequestLogContext,
  fn: () => Promise<T>,
): Promise<T> {
  return requestStorage.run(context, fn);
}

/** Mark the response cache outcome for the single access log line. */
export function markCacheStatus(
  status: NonNullable<RequestLogContext["cacheStatus"]>,
): void {
  const store = requestStorage.getStore();
  if (store) store.cacheStatus = status;
}

export function currentCacheStatus(): RequestLogContext["cacheStatus"] {
  return requestStorage.getStore()?.cacheStatus;
}

/** Logger for the current request, or the process logger outside one. */
export function currentLogger(): Logger {
  return requestStorage.getStore()?.logger ?? rootLogger;
}

export type { Logger };
