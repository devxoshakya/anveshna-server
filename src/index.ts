import { Scalar } from "@scalar/hono-api-reference";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { generateSpecs, type GenerateSpecOptions } from "hono-openapi";
import { rootLogger } from "./lib/logger";
import { CacheUnavailableError, OverloadError } from "./lib/errors";
import {
  metricsHandler,
  registerHttpMetrics,
  requestObservability,
  type AppEnv,
} from "./lib/observability";
import { apiRoutes } from "./routes";
import {
  NotFoundError,
  UpstreamError,
} from "./services/anilist";

const app = new Hono<AppEnv>();

// Outermost: request id, access log, HTTP analytics and the in-flight gauge.
app.use("*", requestObservability());
app.use("*", registerHttpMetrics);
app.use("*", cors({ allowMethods: ["GET", "OPTIONS"] }));
// JSON answers (home is ~141 KB) compress to a tenth. Hono skips 206 responses
// and non-compressible types, so video ranges and segments pass untouched.
app.use("*", compress());

app.get("/health", (c) => c.json({ status: "ok" }));

app.get("/metrics", metricsHandler);

app.get("/", (c) =>
  c.json({
    name: "Anveshna API",
    version: "2.0.0",
    documentation: "/docs",
    openapi: "/openapi.json",
    monitoring: "/metrics (internal, bearer token in production)",
    endpoints: [
      "/api/home",
      "/api/trending",
      "/api/popular",
      "/api/top-rated",
      "/api/search",
      "/api/anime/:id",
      "/api/anime/:id/episodes",
      "/api/anime/:id/episodes/:ep/streams",
      "/api/proxy/hls",
      "/api/proxy/subtitle",
      "/api/proxy/video",
    ],
  }),
);

app.route("/api", apiRoutes);

const openApiOptions: Partial<GenerateSpecOptions> = {
  documentation: {
      openapi: "3.1.0",
      info: {
        title: "Anveshna API",
        version: "2.0.0",
        description:
          "Read-only AniList metadata plus Anikoto and MegaPlay streaming aggregation for the Anveshna UI. List endpoints return { data, pagination }; errors return { error: { code, message } }.",
      },
      tags: [
        {
          name: "Home",
          description: "Aggregated home feed in a single request.",
        },
        {
          name: "Browse",
          description: "Trending, popular, top rated and search listings.",
        },
        {
          name: "Anime",
          description: "Full detail page data and merged episode lists.",
        },
        {
          name: "Streaming",
          description:
            "Aggregated HLS, MP4, iframe, subtitle and dub sources.",
        },
        {
          name: "Proxy",
          description:
          "HLS playlist, subtitle and video proxies that fix CORS and Referer.",
        },
      ],
  },
  defaultValidationErrorResponse: false,
  exclude: ["/", "/health", "/metrics", "/openapi.json", "/docs"],
};

let openApiDocument: string | null = null;

/**
 * Building the spec walks every route and costs ~110ms, so it is built once per
 * process instead of on every request. Each deploy ships a new process, so the
 * document always matches the running code. It must not be cached by a browser
 * or CDN: a stale spec hides newly added endpoints from /docs for as long as
 * the cache lives.
 */
app.get("/openapi.json", async (c) => {
  if (!openApiDocument) {
    openApiDocument = JSON.stringify(
      await generateSpecs(app, openApiOptions, c),
    );
  }

  return c.body(openApiDocument, 200, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
});

const docsPage = Scalar<AppEnv>({
  url: "/openapi.json",
  theme: "elysiajs",
  pageTitle: "Anveshna API",
});

app.get("/docs", (c, next) => {
  c.header("Cache-Control", "no-store");
  return docsPage(c, next);
});

app.notFound((c) =>
  c.json(
    {
      error: {
        code: "NOT_FOUND",
        message: `No route for ${c.req.method} ${c.req.path}`,
      },
    },
    404,
    { "Cache-Control": "no-store" },
  ),
);

app.onError((error, c) => {
  // Route handlers set public cache headers before the controller runs; an
  // error response must never inherit them.
  c.header("Cache-Control", "no-store");
  // The request log is the single place an error is logged. onError only
  // records its kind and a redaction-safe shape for that one log line.
  const record = (kind: string) => {
    c.set("errorKind", kind);
    // Internal failures log the real Error so pino's serializer emits the
    // stack under `err`. Expected 4xx paths log a small redaction-safe shape.
    c.set(
      "error",
      kind === "internal"
        ? error
        : { type: error.name, message: error.message },
    );
  };

  if (error instanceof NotFoundError) {
    record("not_found");
    return c.json(
      { error: { code: "NOT_FOUND", message: error.message } },
      404,
    );
  }

  if (error instanceof CacheUnavailableError) {
    record("cache_unavailable");
    c.header("Retry-After", String(error.retryAfterSeconds));
    return c.json(
      {
        error: {
          code: error.code,
          message: "Cache is unavailable. Try again shortly.",
        },
      },
      503,
    );
  }

  if (error instanceof OverloadError) {
    record("overloaded");
    c.header("Retry-After", String(error.retryAfterSeconds));
    return c.json(
      {
        error: {
          code: error.code,
          message: "Server is busy. Try again shortly.",
        },
      },
      503,
    );
  }

  if (error instanceof UpstreamError) {
    record("upstream");
    return c.json(
      {
        error: {
          code: "UPSTREAM_ERROR",
          message: "AniList is unavailable right now. Try again later.",
        },
      },
      502,
    );
  }

  if (error instanceof HTTPException) {
    record("http");
    return c.json(
      { error: { code: "HTTP_ERROR", message: error.message } },
      error.status,
    );
  }

  record("internal");
  return c.json(
    { error: { code: "INTERNAL_ERROR", message: "Unexpected server error." } },
    500,
  );
});

// Last-resort lifecycle logging; request errors are handled above.
process.on("unhandledRejection", (reason) => {
  rootLogger.error({ err: reason }, "unhandled_rejection");
});
process.on("uncaughtException", (error) => {
  rootLogger.fatal({ err: error }, "uncaught_exception");
});

export default app;
