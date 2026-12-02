import { Scalar } from "@scalar/hono-api-reference";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { openAPIRouteHandler } from "hono-openapi";
import { apiRoutes } from "./routes";
import {
  NotFoundError,
  UpstreamError,
} from "./services/anilist";

const app = new Hono();

app.use("*", cors({ allowMethods: ["GET", "OPTIONS"] }));

app.get("/health", (c) => c.json({ status: "ok" }));

app.get("/", (c) =>
  c.json({
    name: "Anveshna API",
    version: "2.0.0",
    documentation: "/docs",
    openapi: "/openapi.json",
    endpoints: [
      "/api/home",
      "/api/trending",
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

app.get(
  "/openapi.json",
  openAPIRouteHandler(app, {
    documentation: {
      openapi: "3.1.0",
      info: {
        title: "Anveshna API",
        version: "2.0.0",
        description:
          "Read-only AniList metadata plus Anikoto, MegaPlay and DesiDub streaming aggregation for the Anveshna UI. List endpoints return { data, pagination }; errors return { error: { code, message } }.",
      },
      tags: [
        {
          name: "Home",
          description: "Aggregated home feed in a single request.",
        },
        {
          name: "Browse",
          description: "Trending and search listings.",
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
    exclude: ["/", "/health", "/openapi.json", "/docs"],
  }),
);

app.get(
  "/docs",
  Scalar({
    url: "/openapi.json",
    theme: "elysiajs",
    pageTitle: "Anveshna API",
  }),
);

app.notFound((c) =>
  c.json(
    {
      error: {
        code: "NOT_FOUND",
        message: `No route for ${c.req.method} ${c.req.path}`,
      },
    },
    404,
  ),
);

app.onError((error, c) => {
  if (error instanceof NotFoundError) {
    return c.json(
      { error: { code: "NOT_FOUND", message: error.message } },
      404,
    );
  }

  if (error instanceof UpstreamError) {
    console.error("anilist_error", error.message);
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
    return c.json(
      { error: { code: "HTTP_ERROR", message: error.message } },
      error.status,
    );
  }

  console.error("unhandled_error", error);
  return c.json(
    { error: { code: "INTERNAL_ERROR", message: "Unexpected server error." } },
    500,
  );
});

export default app;
