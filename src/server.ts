import { serve } from "@hono/node-server";
import app from "./index";

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

if (process.env.NODE_ENV === "production" && !process.env.PUBLIC_BASE_URL) {
  console.warn(
    "public_base_url_unset",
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
    console.log(`Anveshna API listening on http://${hostname}:${info.port}`);
  },
);

function shutdown(signal: string) {
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
