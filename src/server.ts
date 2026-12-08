import { serve } from "@hono/node-server";
import app from "./index";
import { rootLogger } from "./lib/logger";
import { redisStore } from "./lib/redis";

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

if (process.env.NODE_ENV === "production" && !process.env.PUBLIC_BASE_URL) {
  rootLogger.warn(
    { event: "public_base_url_unset" },
    "Proxy URLs will use the request Host header; set PUBLIC_BASE_URL behind a reverse proxy.",
  );
}

// Caching is off when the backend is missing, which is the exact uncached
// load path that caused the December 8 OOM. Never let that be silent in prod.
if (process.env.NODE_ENV === "production" && !redisStore) {
  rootLogger.error(
    {
      event: "redis_cache_disabled",
      redisUrlConfigured: Boolean((process.env.REDIS_URL ?? "").trim()),
      cacheDisabled: process.env.CACHE_DISABLED === "1",
    },
    "Response cache is disabled; every request will hit upstream. Set REDIS_URL (and CACHE_DISABLED=0).",
  );
}

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname,
  },
  (info) => {
    rootLogger.info(
      {
        hostname,
        port: info.port,
        environment: process.env.NODE_ENV ?? "development",
        metricsEnabled: process.env.METRICS_ENABLED !== "0",
      },
      "server_started",
    );
  },
);

function shutdown(signal: string) {
  rootLogger.info({ signal }, "server_stopping");
  server.close(() => {
    redisStore?.close();
    rootLogger.info({ signal }, "server_stopped");
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
