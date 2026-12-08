import { prometheus } from "@hono/prometheus";
import { timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { rootLogger, runWithRequestLog, type Logger } from "./logger";
import {
  observeHttpRequestSize,
  observeHttpResponseSize,
  recordHttpError,
  registry,
  httpInFlightGauge,
} from "./metrics";

/** Monitoring endpoints never become request analytics or access logs. */
export const ANALYTICS_EXCLUDED = new Set(["/metrics", "/health"]);

export type AppEnv = {
  Variables: {
    requestId: string;
    logger: Logger;
    errorKind?: string;
    error?: unknown;
  };
};

export const { registerMetrics } = prometheus({
  registry,
  prefix: "anveshna_",
});

/** @hono/prometheus has no exclusion option, so gate its middleware here. */
export const registerHttpMetrics: MiddlewareHandler<AppEnv> = async (
  c,
  next,
) => {
  if (ANALYTICS_EXCLUDED.has(c.req.path)) return next();
  return registerMetrics(c, next);
};

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

function requestIdFrom(header: string | undefined): string {
  return header && REQUEST_ID_PATTERN.test(header) ? header : crypto.randomUUID();
}

function routeLabel(context: Context): string {
  // Keep the same template @hono/prometheus records ("/*" for no match) so
  // both metric families can be joined on (method, route).
  return context.req.routePath || "unknown";
}

function errorKindFor(status: number, kind: string | undefined): string {
  if (kind) return kind;
  if (status === 400) return "validation";
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status === 502 || status === 503 || status === 504) return "upstream";
  if (status >= 500) return "internal";
  return "http";
}

function contentLength(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value.trim() === "") {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

const QUIET_SUCCESS_ROUTES = new Set(["/api/proxy/segment", "/api/proxy/video"]);

/**
 * Request id, request-scoped child logger, concurrency, sizes, error counts
 * and exactly one access log line per request. Error responses are logged here
 * (not again in onError), with the structured error attached.
 */
export function requestObservability(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (ANALYTICS_EXCLUDED.has(c.req.path)) return next();

    const requestId = requestIdFrom(c.req.header("x-request-id"));
    const logger = rootLogger.child({ requestId });
    const logContext: { requestId: string; logger: Logger; cacheStatus?: "hit" | "miss" | "error" | "bypass" } = {
      requestId,
      logger,
    };
    c.set("requestId", requestId);
    c.set("logger", logger);
    c.header("x-request-id", requestId);

    const started = performance.now();
    const requestBytes = contentLength(c.req.header("content-length"));

    httpInFlightGauge().inc();

    try {
      await runWithRequestLog(logContext, () => next());
    } finally {
      httpInFlightGauge().dec();

      const method = c.req.method;
      const route = routeLabel(c);
      const status = c.res.status;
      const durationSeconds = (performance.now() - started) / 1_000;

      if (requestBytes !== undefined) {
        observeHttpRequestSize(method, route, requestBytes);
      }

      const responseBytes = contentLength(c.res.headers.get("content-length"));
      if (responseBytes !== undefined) {
        observeHttpResponseSize(method, route, responseBytes);
      }

      const errorKind = c.get("errorKind") as string | undefined;
      if (status >= 400) {
        recordHttpError(method, route, status, errorKindFor(status, errorKind));
      }

      // requestId is already on the child logger; adding it again would emit
      // the field twice.
      const fields: Record<string, unknown> = {
        method,
        route,
        path: c.req.path.slice(0, 200),
        status,
        durationMs: Math.round(durationSeconds * 1_000),
        ...(responseBytes !== undefined ? { responseBytes } : {}),
        ...(errorKind ? { errorKind } : {}),
      };

      const cache = logContext.cacheStatus;
      if (cache) fields.cache = cache;

      const error = c.get("error");
      // A real Error goes through pino's err serializer (stack included).
      // Validation/not-found paths keep a small structured `error` object.
      if (error instanceof Error) {
        fields.err = error;
      } else if (error) {
        fields.error = error;
      }

      if (status >= 500) {
        logger.error(fields, "request_failed");
      } else if (status >= 400) {
        logger.warn(fields, "request_failed");
      } else if (QUIET_SUCCESS_ROUTES.has(route)) {
        // Segment/playback traffic is high volume; errors above still log.
        logger.debug(fields, "request_completed");
      } else {
        logger.info(fields, "request_completed");
      }
    }
  };
}

function safeTokenEquals(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * /metrics is internal. With METRICS_TOKEN set it requires a bearer token;
 * without one it is available only outside production, so a production
 * deployment cannot accidentally publish it. METRICS_ENABLED=0 disables it.
 */
function metricsAuthorized(c: Context): boolean {
  if (process.env.METRICS_ENABLED === "0") return false;

  const token = (process.env.METRICS_TOKEN ?? "").trim();
  if (!token) return process.env.NODE_ENV !== "production";

  const header = c.req.header("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return safeTokenEquals(header.slice(prefix.length).trim(), token);
}

export async function metricsHandler(c: Context): Promise<Response> {
  if (!metricsAuthorized(c)) {
    const tokenConfigured = Boolean((process.env.METRICS_TOKEN ?? "").trim());
    return tokenConfigured
      ? c.json({ error: { code: "UNAUTHORIZED", message: "Unauthorized." } }, 401)
      : c.notFound();
  }

  return c.body(await registry.metrics(), 200, {
    "Content-Type": registry.contentType,
    "Cache-Control": "no-store",
  });
}
