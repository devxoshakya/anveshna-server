import { serve } from "@hono/node-server";
import app from "./index";
import { rootLogger } from "./lib/logger";

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

if (process.env.NODE_ENV === "production" && !process.env.PUBLIC_BASE_URL) {
  rootLogger.warn(
    { event: "public_base_url_unset" },
    "Proxy URLs will use the request Host header; set PUBLIC_BASE_URL behind a reverse proxy.",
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
    rootLogger.info({ signal }, "server_stopped");
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
