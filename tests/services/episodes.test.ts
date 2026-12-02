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
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: true }, deps());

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
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: true }, deps());
    const third = result.episodes[2];

    expect(third.providers.anikoto.available).toBe(false);
    expect(third.providers.anikoto.episodeId).toBeNull();
    expect(third.providers.anikoto.servers).toBeNull();
    expect(third.providers.desidub.available).toBe(false);
    expect(third.providers.megaplay.available).toBe(true);
  });

  test("summarizes episode availability, not raw server counts", async () => {
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: true }, deps());

    expect(result.summary).toEqual({
      totalEpisodes: 28,
      anikoto: { sub: 2, dub: 2, raw: 0 },
      megaplay: { sub: 28, dub: 28, raw: 0 },
      desidub: { sub: 0, dub: 1, raw: 0 },
    });
  });

  test("skips provider probes when probe is false", async () => {
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: false }, deps());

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
      { provider: "all", probe: true },
      deps({ getAnikotoEpisodes: async () => longList }),
    );

    expect(result.episodes[49].providers.anikoto.servers).not.toBeNull();
    expect(result.episodes[50].providers.anikoto.servers).toBeNull();
  });

  test("lists planned episodes but only marks aired ones as MegaPlay-available", async () => {
    const result = await getAnimeEpisodes(
      154587,
      { provider: "all", probe: false },
      deps({
        fetchMediaBasic: async () => ({
          ...basicMedia,
          status: "RELEASING",
          episodes: 12,
          nextAiringEpisode: {
            episode: 6,
            airingAt: 1,
            timeUntilAiring: 1,
          },
        }),
      }),
    );

    expect(result.episodes).toHaveLength(12);
    expect(result.episodes[4].providers.megaplay.available).toBe(true);
    expect(result.episodes[5].providers.megaplay.available).toBe(false);
    expect(result.episodes[5].providers.megaplay.episodeId).toBeNull();
    expect(result.summary.megaplay).toEqual({ sub: 5, dub: 5, raw: 0 });
    expect(result.summary.totalEpisodes).toBe(12);
  });

  test("still returns MegaPlay episodes when no provider slug resolves", async () => {
    const result = await getAnimeEpisodes(
      154587,
      { provider: "all", probe: true },
      deps({ getSiteIds: async () => null }),
    );

    expect(result.episodes).toHaveLength(28);
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.episodes[0].providers.desidub.available).toBe(false);
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
  });

  test("defaults to Anikoto and skips probes and other providers", async () => {
    let desidubEpisodesCalled = false;
    let anikotoProbes = 0;
    let mappingSource: string | undefined;

    const result = await getAnimeEpisodes(
      154587,
      {},
      deps({
        getSiteIds: async (_id, source) => {
          mappingSource = source;
          return siteIds;
        },
        getDesidubEpisodes: async () => {
          desidubEpisodesCalled = true;
          return desidubEpisodes;
        },
        getAnikotoServers: async () => {
          anikotoProbes += 1;
          return anikotoServers;
        },
      }),
    );

    expect(result.provider).toBe("anikoto");
    expect(result.probed).toBe(false);
    expect(mappingSource).toBe("anikoto");
    expect(desidubEpisodesCalled).toBe(false);
    expect(anikotoProbes).toBe(0);
    expect(result.episodes[0].providers.anikoto.available).toBe(true);
    expect(result.episodes[0].providers.anikoto.servers).toBeNull();
    expect(result.episodes[0].providers.desidub.available).toBe(false);
    expect(result.episodes[0].providers.megaplay.available).toBe(false);
    expect(result.episodes[0].titles.desidub).toBeNull();
    expect(result.summary.desidub).toEqual({ sub: 0, dub: 0, raw: 0 });
  });

  test("uses AniList IDs directly for a MegaPlay-only episode list", async () => {
    let siteIdsCalled = false;
    let providerEpisodesCalled = false;
    let probesCalled = false;

    const result = await getAnimeEpisodes(
      154587,
      { provider: "megaplay" },
      deps({
        getSiteIds: async () => {
          siteIdsCalled = true;
          return siteIds;
        },
        getAnikotoEpisodes: async () => {
          providerEpisodesCalled = true;
          return anikotoEpisodes;
        },
        getDesidubEpisodes: async () => {
          providerEpisodesCalled = true;
          return desidubEpisodes;
        },
        getAnikotoServers: async () => {
          probesCalled = true;
          return anikotoServers;
        },
        getDesidubServers: async () => {
          probesCalled = true;
          return desidubServers;
        },
      }),
    );

    expect(siteIdsCalled).toBe(false);
    expect(providerEpisodesCalled).toBe(false);
    expect(probesCalled).toBe(false);
    expect(result.provider).toBe("megaplay");
    expect(result.probed).toBe(false);
    expect(result.episodes).toHaveLength(28);
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.summary.megaplay).toEqual({ sub: 28, dub: 28, raw: 0 });
  });

  test("maps and probes only the requested DesiDub provider", async () => {
    let mappingSource: string | undefined;
    let anikotoEpisodesCalled = false;
    let anikotoProbes = 0;

    const result = await getAnimeEpisodes(
      154587,
      { provider: "desidub", probe: true },
      deps({
        getSiteIds: async (_id, source) => {
          mappingSource = source;
          return { ...siteIds, siteIds: { desidub: siteIds.siteIds.desidub } };
        },
        getAnikotoEpisodes: async () => {
          anikotoEpisodesCalled = true;
          return anikotoEpisodes;
        },
        getAnikotoServers: async () => {
          anikotoProbes += 1;
          return anikotoServers;
        },
      }),
    );

    expect(mappingSource).toBe("desidub");
    expect(anikotoEpisodesCalled).toBe(false);
    expect(anikotoProbes).toBe(0);
    expect(result.provider).toBe("desidub");
    expect(result.probed).toBe(true);
    expect(result.episodes[0].providers.desidub.servers).toEqual({
      sub: 0,
      dub: 2,
      raw: 0,
    });
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.episodes[0].titles.anikoto).toBeNull();
  });
});
