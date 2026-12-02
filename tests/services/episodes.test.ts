import { describe, expect, test } from "bun:test";
import {
  getAnimeEpisodes,
  type EpisodeDeps,
} from "../../src/services/episodes";
import {
  anikotoEpisodes,
  anikotoServers,
  basicMedia,
  desidubEpisodes,
  desidubServers,
  siteIds,
} from "../fixtures";

function deps(overrides: Partial<EpisodeDeps> = {}): EpisodeDeps {
  return {
    fetchMediaBasic: async () => basicMedia,
    getSiteIds: async () => siteIds,
    getAnikotoEpisodes: async () => anikotoEpisodes,
    getDesidubEpisodes: async () => desidubEpisodes,
    getAnikotoServers: async () => anikotoServers,
    getDesidubServers: async () => desidubServers,
    ...overrides,
  };
}

describe("getAnimeEpisodes", () => {
  test("merges provider episodes with AniList titles and counts", async () => {
    const result = await getAnimeEpisodes(154587, {}, deps());

    expect(result.anime.title.romaji).toBe("Sousou no Frieren");
    expect(result.episodes).toHaveLength(28);

    const first = result.episodes[0];
    expect(first.number).toBe(1);
    expect(first.title).toBe("Episode 1 - The Journey's End");
    expect(first.thumbnail).toBe("https://img/ep1.jpg");
    expect(first.titles.anikoto).toBe("Episode 1");
    expect(first.titles.desidub).toBe("Episode 1 - Hindi");
    expect(first.providers.anikoto).toMatchObject({
      available: true,
      episodeId: "anikoto-ep-1",
      servers: { sub: 2, dub: 1, raw: 0 },
    });
    expect(first.providers.desidub).toMatchObject({
      available: true,
      episodeId: "desidub-ep-1",
      servers: { sub: 0, dub: 2, raw: 0 },
      dubGroups: ["Hindi"],
    });
    expect(first.providers.megaplay).toMatchObject({
      available: true,
      episodeId: "1",
      servers: { sub: 1, dub: 1, raw: 0 },
    });
  });

  test("marks only the providers that list an episode as available", async () => {
    const result = await getAnimeEpisodes(154587, {}, deps());
    const third = result.episodes[2];

    expect(third.providers.anikoto.available).toBe(false);
    expect(third.providers.anikoto.episodeId).toBeNull();
    expect(third.providers.anikoto.servers).toBeNull();
    expect(third.providers.desidub.available).toBe(false);
    expect(third.providers.megaplay.available).toBe(true);
  });

  test("summarizes episode availability, not raw server counts", async () => {
    const result = await getAnimeEpisodes(154587, {}, deps());

    expect(result.summary).toEqual({
      totalEpisodes: 28,
      anikoto: { sub: 2, dub: 2, raw: 0 },
      megaplay: { sub: 28, dub: 28, raw: 0 },
      desidub: { sub: 0, dub: 1, raw: 0 },
    });
  });

  test("skips provider probes when probe is false", async () => {
    const result = await getAnimeEpisodes(154587, { probe: false }, deps());

    expect(result.episodes[0].providers.anikoto.servers).toBeNull();
    expect(result.episodes[0].providers.desidub.servers).toBeNull();
    expect(result.summary.anikoto).toEqual({ sub: 0, dub: 0, raw: 0 });
    expect(result.summary.megaplay).toEqual({ sub: 28, dub: 28, raw: 0 });
  });

  test("caps costly probes at 50 episodes", async () => {
    const longList = Array.from({ length: 60 }, (_, index) => ({
      num: index + 1,
      id: `anikoto-ep-${index + 1}`,
      title: `Episode ${index + 1}`,
    }));

    const result = await getAnimeEpisodes(
      154587,
      {},
      deps({ getAnikotoEpisodes: async () => longList }),
    );

    expect(result.episodes[49].providers.anikoto.servers).not.toBeNull();
    expect(result.episodes[50].providers.anikoto.servers).toBeNull();
  });

  test("still returns MegaPlay episodes when no provider slug resolves", async () => {
    const result = await getAnimeEpisodes(
      154587,
      {},
      deps({ getSiteIds: async () => null }),
    );

    expect(result.episodes).toHaveLength(28);
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.episodes[0].providers.desidub.available).toBe(false);
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
  });
});
