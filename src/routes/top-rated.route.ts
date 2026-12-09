import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { getTopRated } from "../controllers/browse.controller";
import { validateQuery } from "../lib/validate";
import { CompactAnimeListResponseSchema } from "../schemas/anime";
import { ErrorSchema } from "../schemas/error";
import { listingQuerySchema } from "../schemas/params";

export const topRatedRoutes = new Hono();

topRatedRoutes.get(
  "/",
  describeRoute({
    tags: ["Browse"],
    summary: "Get top rated anime",
    description:
      "A single page of the highest rated anime, sorted by AniList score. Returns 9 fields per anime, cached for 7 days.",
    responses: {
      200: {
        description: "Top rated page",
        content: {
          "application/json": {
            schema: resolver(CompactAnimeListResponseSchema),
          },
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
  validateQuery(listingQuerySchema),
  async (c) => {
    c.header("Cache-Control", "public, max-age=604800, s-maxage=604800");
    return c.json(await getTopRated(c.req.valid("query")));
  },
);
