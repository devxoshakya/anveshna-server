import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { getHome } from "../controllers/home.controller";
import { HomeResponseSchema } from "../schemas/anime";
import { ErrorSchema } from "../schemas/error";

export const homeRoutes = new Hono();

homeRoutes.get(
  "/",
  describeRoute({
    tags: ["Home"],
    summary: "Get the home feed",
    description:
      "Six top-airing anime and six upcoming anime, each cached independently (6 hours and 3 days). The two GraphQL queries are field-selected and only the expired shelf is refreshed.",
    responses: {
      200: {
        description: "Home feed",
        content: { "application/json": { schema: resolver(HomeResponseSchema) } },
      },
      502: {
        description: "AniList request failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  async (c) => {
    c.header("Cache-Control", "public, max-age=21600, s-maxage=21600");
    return c.json(await getHome());
  },
);
