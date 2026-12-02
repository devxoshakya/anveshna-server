import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { searchAnime } from "../controllers/browse.controller";
import { validateQuery } from "../lib/validate";
import { AnimeListResponseSchema } from "../schemas/anime";
import { ErrorSchema } from "../schemas/error";
import { searchQuerySchema } from "../schemas/params";

export const searchRoutes = new Hono();

searchRoutes.get(
  "/",
  describeRoute({
    tags: ["Browse"],
    summary: "Search anime",
    description:
      "Search by title and/or filters. Genres are comma-separated (for example genres=Action,Fantasy). Results are paginated for infinite scroll.",
    responses: {
      200: {
        description: "Search page",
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
  validateQuery(searchQuerySchema),
  async (c) => {
    c.header(
      "Cache-Control",
      "public, max-age=60, s-maxage=60, stale-while-revalidate=120",
    );
    return c.json(await searchAnime(c.req.valid("query")));
  },
);
