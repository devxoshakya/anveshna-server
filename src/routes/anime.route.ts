import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import {
  getAnimeDetailPage,
  getAnimeEpisodesPage,
  getAnimeStreamsPage,
} from "../controllers/anime.controller";
import { validateParams, validateQuery } from "../lib/validate";
import { requestBaseUrl } from "../lib/url";
import { AnimeDetailSchema } from "../schemas/detail";
import { EpisodeListResponseSchema } from "../schemas/episodes";
import { ErrorSchema } from "../schemas/error";
import {
  animeIdParamSchema,
  episodeParamSchema,
  episodeQuerySchema,
  streamQuerySchema,
} from "../schemas/params";
import { StreamResponseSchema } from "../schemas/streams";

export const animeRoutes = new Hono();

animeRoutes.get(
  "/:id",
  describeRoute({
    tags: ["Anime"],
    summary: "Get full anime detail",
    description:
      "One response for the detail page: AniList media data, tags, studios, relations, characters and Japanese voice actors, recommendations, external links, trailer, streaming episodes, rankings, next airing episode, plus the MAL score and artwork gallery.",
    responses: {
      200: {
        description: "Full anime detail",
        content: {
          "application/json": { schema: resolver(AnimeDetailSchema) },
        },
      },
      400: {
        description: "Invalid AniList ID",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      404: {
        description: "Anime not found",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "AniList or MAL request failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateParams(animeIdParamSchema),
  async (c) => {
    c.header(
      "Cache-Control",
      "public, max-age=21600, s-maxage=21600",
    );
    return c.json(await getAnimeDetailPage(c.req.valid("param").id));
  },
);

animeRoutes.get(
  "/:id/episodes",
  describeRoute({
    tags: ["Anime"],
    summary: "Get an episode list",
    description:
      "Fetch one provider at a time by default (anikoto) so the response stays fast. Every episode number is merged with AniList titles/thumbnails and the selected provider's availability. Pass provider=all to aggregate Anikoto, MegaPlay and DesiDub. Server counts are only probed with probe=true (up to 50 episodes).",
    responses: {
      200: {
        description: "Merged episode list",
        content: {
          "application/json": {
            schema: resolver(EpisodeListResponseSchema),
          },
        },
      },
      400: {
        description: "Invalid AniList ID",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      404: {
        description: "Anime not found",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "AniList request failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateParams(animeIdParamSchema),
  validateQuery(episodeQuerySchema),
  async (c) => {
    c.header("Cache-Control", "public, max-age=3600, s-maxage=3600");
    return c.json(
      await getAnimeEpisodesPage(
        c.req.valid("param").id,
        c.req.valid("query"),
      ),
    );
  },
);

animeRoutes.get(
  "/:id/episodes/:ep/streams",
  describeRoute({
    tags: ["Streaming"],
    summary: "Get stream sources for one episode",
    description:
      "Resolves one provider by default (anikoto) and returns its HLS/MP4/iframe sources with proxied playlists, subtitles, audio tracks and qualities. Pass provider=all to aggregate Anikoto, MegaPlay and DesiDub. Failed servers are returned separately instead of failing the whole request.",
    responses: {
      200: {
        description: "Aggregated streams",
        content: {
          "application/json": { schema: resolver(StreamResponseSchema) },
        },
      },
      400: {
        description: "Invalid ID, episode or query",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      404: {
        description: "Anime or episode not found",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "All providers failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateParams(episodeParamSchema),
  validateQuery(streamQuerySchema),
  async (c) => {
    c.header("Cache-Control", "public, max-age=300, s-maxage=300");
    return c.json(
      await getAnimeStreamsPage(
        c.req.valid("param"),
        c.req.valid("query"),
        requestBaseUrl(c),
      ),
    );
  },
);
