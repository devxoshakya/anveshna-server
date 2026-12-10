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
      "One 25-field response for the detail page: core metadata, studios, trailer, site URL, PREQUEL/SEQUEL relations, 12 recommendations and the next airing episode (or null). Descriptions are plain text.",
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
    const page = await getAnimeDetailPage(c.req.valid("param").id);
    // Shortened when the next episode airs sooner than the six-hour cap.
    c.header(
      "Cache-Control",
      `public, max-age=${page.cacheSeconds}, s-maxage=${page.cacheSeconds}`,
    );
    return c.json({ data: page.data });
  },
);

animeRoutes.get(
  "/:id/episodes",
  describeRoute({
    tags: ["Anime"],
    summary: "Get an episode list",
    description:
      "The list is built from MegaPlay's AniList/MAL episode range (1..N) but only contains episodes that have aired; a show airing today is included only once TMDB has a still and a real title. Each episode is enriched with MAL/TMDB metadata: title, description, ISO release date, high-quality thumbnail, filler/recap and MegaPlay sub/dub availability. provider selects extra Anikoto availability to merge (megaplay by default). Probes are capped at 50 episodes; pass probe=false to skip the optional Anikoto server probes. The response includes nextAiringEpisode (or null) so the client can count down; the same value drives the cache expiry.",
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
    const page = await getAnimeEpisodesPage(
      c.req.valid("param").id,
      c.req.valid("query"),
    );
    // A payload with incomplete TMDB metadata is cached for 30 seconds, not an
    // hour, so the browser retries once the upstream recovers.
    c.header(
      "Cache-Control",
      `public, max-age=${page.cacheSeconds}, s-maxage=${page.cacheSeconds}`,
    );
    return c.json({ data: page.data });
  },
);

animeRoutes.get(
  "/:id/episodes/:ep/streams",
  describeRoute({
    tags: ["Streaming"],
    summary: "Get stream sources for one episode",
    description:
      "Resolves one provider (anikoto by default) and returns its HLS/MP4/iframe sources with proxied playlists, subtitles, audio tracks and qualities. The response includes AniSkip intro/outro skip times for the episode. Pass provider=all to aggregate Anikoto and MegaPlay. Failed servers are returned separately instead of failing the whole request.",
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
