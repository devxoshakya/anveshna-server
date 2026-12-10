import { describe, expect, test } from "bun:test";
import {
  getAnimeDetailPage,
  getAnimeEpisodesPage,
  getAnimeStreamsPage,
} from "../../src/controllers/anime.controller";
import { mapAnimeSummary, mapMediaDetail } from "../../src/mappers/detail";
import type { EpisodeListResponse } from "../../src/schemas/episodes";
import type { StreamResponse } from "../../src/schemas/streams";
import { basicMedia, detailMedia } from "../fixtures";

const detail = mapMediaDetail(detailMedia);

const episodes: EpisodeListResponse["data"] = {
  provider: "all",
  probed: true,
  anime: mapAnimeSummary(basicMedia),
  nextAiringEpisode: null,
  episodes: [],
  summary: {
    totalEpisodes: 28,
    anikoto: { sub: 0, dub: 0, raw: 0 },
    megaplay: { sub: 0, dub: 0, raw: 0 },
  },
};

const streams: StreamResponse["data"] = {
  provider: "anikoto",
  anime: mapAnimeSummary(basicMedia),
  episode: 1,
  type: "sub",
  skip: { intro: null, outro: null },
  sources: [],
  failures: [],
  providers: [],
};

describe("anime controller", () => {
  test("wraps detail in the data envelope", async () => {
    let received: number | null = null;

    const body = await getAnimeDetailPage(154587, {
      getAnimeDetail: async (id) => {
        received = id;
        return detail;
      },
    });

    expect(received!).toBe(154587);
    expect(body.data.id).toBe(154587);
    expect(body.data.relations).toHaveLength(1);
  });

  test("forwards the episode provider and probe options", async () => {
    let received:
      | { id: number; provider: string; probe: boolean }
      | null = null;

    const body = await getAnimeEpisodesPage(
      154587,
      { provider: "all", probe: true },
      {
        getAnimeEpisodesEntry: async (id, options) => {
          received = {
            id,
            provider: options?.provider ?? "anikoto",
            probe: options?.probe ?? false,
          };
          return { data: episodes, partial: false };
        },
      },
    );

    expect(received!).toEqual({
      id: 154587,
      provider: "all",
      probe: true,
    });
    expect(body.data.summary.totalEpisodes).toBe(28);
    expect(body.data.provider).toBe("all");
    // basicMedia is finished, so the list is cached like a completed show.
    expect(body.cacheSeconds).toBe(2_592_000);
  });

  test("shortens the episode cache when the metadata is partial", async () => {
    const body = await getAnimeEpisodesPage(
      154587,
      { provider: "megaplay", probe: false },
      {
        getAnimeEpisodesEntry: async () => ({ data: episodes, partial: true }),
      },
    );

    expect(body.cacheSeconds).toBe(30);
    expect(body.data.episodes).toEqual([]);
  });

  test("exposes the next airing episode with a fresh countdown", async () => {
    const airingAt = Math.floor(Date.now() / 1_000) + 3_600;
    const body = await getAnimeEpisodesPage(
      154587,
      { provider: "megaplay", probe: false },
      {
        getAnimeEpisodesEntry: async () => ({
          data: {
            ...episodes,
            anime: { ...episodes.anime, status: "RELEASING" },
            nextAiringEpisode: {
              episode: 6,
              airingAt,
              // Stale value from when the payload was cached.
              timeUntilAiring: 999_999,
            },
          },
          partial: false,
        }),
      },
    );

    expect(body.data.nextAiringEpisode?.episode).toBe(6);
    // Recomputed from airingAt, not passed through from the cache.
    expect(body.data.nextAiringEpisode?.timeUntilAiring).toBeLessThanOrEqual(
      3_600,
    );
    expect(body.data.nextAiringEpisode?.timeUntilAiring).toBeGreaterThan(3_000);
    expect(body.cacheSeconds).toBeLessThanOrEqual(3_300);
    expect(body.cacheSeconds).toBeGreaterThan(3_000);
  });

  test("recomputes a cached detail countdown from its air time", async () => {
    const airingAt = Math.floor(Date.now() / 1_000) + 3_600;
    const body = await getAnimeDetailPage(154587, {
      getAnimeDetail: async () => ({
        ...detail,
        nextAiringEpisode: {
          episode: 3,
          airingAt,
          timeUntilAiring: 999_999,
        },
      }),
    });

    expect(body.data.nextAiringEpisode?.timeUntilAiring).toBeLessThanOrEqual(
      3_600,
    );
    expect(body.data.nextAiringEpisode?.timeUntilAiring).toBeGreaterThan(3_000);
    expect(body.cacheSeconds).toBeLessThanOrEqual(3_300);
  });

  test("forwards stream params, query and base URL", async () => {
    let received:
      | { id: number; ep: number; type: string; provider: string; baseUrl: string }
      | null = null;

    const body = await getAnimeStreamsPage(
      { id: 154587, ep: 1 },
      { type: "dub", provider: "anikoto" },
      "https://api.example",
      {
        getEpisodeStreams: async (id, ep, options) => {
          received = {
            id,
            ep,
            type: options.type,
            provider: options.provider,
            baseUrl: options.baseUrl,
          };
          return {
            ...streams,
            type: options.type,
            provider: options.provider,
          };
        },
      },
    );

    expect(received!).toEqual({
      id: 154587,
      ep: 1,
      type: "dub",
      provider: "anikoto",
      baseUrl: "https://api.example",
    });
    expect(body.data.type).toBe("dub");
  });
});
