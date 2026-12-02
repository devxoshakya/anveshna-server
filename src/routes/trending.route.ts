import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { getTrending } from "../controllers/browse.controller";
import { validateQuery } from "../lib/validate";
import { AnimeListResponseSchema } from "../schemas/anime";
import { ErrorSchema } from "../schemas/error";
import { trendingQuerySchema } from "../schemas/params";

export const trendingRoutes = new Hono();

trendingRoutes.get(
  "/",
  describeRoute({
    tags: ["Browse"],
    summary: "Get trending anime",
    description:
      "A single page of trending anime for a season and year. Defaults to the current UTC season and year.",
    responses: {
      200: {
        description: "Trending page",
        content: {
          "application/json": { schema: resolver(AnimeListResponseSchema) },
        },
      },
      400: {
        description: "Invalid query parameters",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "AniList request failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateQuery(trendingQuerySchema),
  async (c) => {
    c.header(
      "Cache-Control",
      "public, max-age=600, s-maxage=600, stale-while-revalidate=1200",
    );
    return c.json(await getTrending(c.req.valid("query")));
  },
);
