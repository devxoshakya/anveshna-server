import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { getHome } from "../controllers/home.controller";
import { validateQuery } from "../lib/validate";
import { HomeResponseSchema } from "../schemas/anime";
import { ErrorSchema } from "../schemas/error";
import { homeQuerySchema } from "../schemas/params";

export const homeRoutes = new Hono();

homeRoutes.get(
  "/",
  describeRoute({
    tags: ["Home"],
    summary: "Get the home feed",
    description:
      "Trending, popular, top rated, top airing and upcoming anime in one response. The server makes one aliased AniList GraphQL request.",
    responses: {
      200: {
        description: "Aggregated home feed",
        content: { "application/json": { schema: resolver(HomeResponseSchema) } },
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
  validateQuery(homeQuerySchema),
  async (c) => {
    c.header(
      "Cache-Control",
      "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
    );
    return c.json(await getHome(c.req.valid("query")));
  },
);
