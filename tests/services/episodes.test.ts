import { describe, expect, test } from "bun:test";
import {
  getAnimeEpisodes,
  isEpisodeVisible,
  loadAnimeEpisodes,
  type EpisodeDeps,
} from "../../src/services/episodes";
import {
  anikotoEpisodes,
  anikotoServers,
  basicMedia,
  malMetadata,
  siteIds,
  tmdbEpisode,
} from "../fixtures";

function deps(overrides: Partial<EpisodeDeps> = {}): EpisodeDeps {
  return {
    fetchMediaBasic: async () => basicMedia,
    getSiteIds: async () => siteIds,
    getAnikotoEpisodes: async () => anikotoEpisodes,
    getAnikotoServers: async () => anikotoServers,
    getMalMetadata: async () => malMetadata,
    getMalEpisodes: async () => [],
    lookupTmdbEpisode: async () => ({ data: null, transient: false }),
    getMegaPlayEpisodeAvailability: async () => ({ sub: true, dub: true }),
    ...overrides,
  };
}

describe("isEpisodeVisible", () => {
  const today = "2026-12-04";
  const episode = (
    overrides: Partial<{
      number: number;
      aired: string | null;
      title: string | null;
      thumbnail: string | null;
    }> = {},
  ) => ({
    number: 1,
    aired: "2026-11-26",
    title: "Sapphire Berry",
    thumbnail: "https://image.tmdb.org/t/p/w780/still.jpg",
    ...overrides,
  });

  test("keeps an aired episode even when metadata is missing", () => {
    expect(
      isEpisodeVisible(episode({ title: null, thumbnail: null }), 12, today),
    ).toBe(true);
  });

  test("hides an episode whose air date is in the future", () => {
    expect(isEpisodeVisible(episode({ aired: "2026-12-05" }), 12, today)).toBe(
      false,
    );
  });

  test("falls back to the aired count when the date is unknown", () => {
    expect(isEpisodeVisible(episode({ number: 5, aired: null }), 5, today)).toBe(
      true,
    );
    expect(isEpisodeVisible(episode({ number: 6, aired: null }), 5, today)).toBe(
      false,
    );
    expect(
      isEpisodeVisible(episode({ number: 2, aired: "not a date" }), 5, today),
    ).toBe(true);
  });

  test("keeps a complete episode that airs today", () => {
    expect(isEpisodeVisible(episode({ aired: today }), 12, today)).toBe(true);
  });

  test("hides today's episode until it has a still and a real title", () => {
    expect(
      isEpisodeVisible(episode({ aired: today, thumbnail: null }), 12, today),
    ).toBe(false);
    expect(
      isEpisodeVisible(episode({ aired: today, title: "Episode 2" }), 12, today),
    ).toBe(false);
    expect(
      isEpisodeVisible(episode({ aired: today, title: null }), 12, today),
    ).toBe(false);
  });
});

describe("getAnimeEpisodes", () => {
  test("merges provider episodes with AniList titles and counts", async () => {
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: true }, deps());

    expect(result.anime.title.romaji).toBe("Sousou no Frieren");
    expect(result.episodes).toHaveLength(28);
    expect(result.nextAiringEpisode).toBeNull();

    const first = result.episodes[0];
    expect(first.number).toBe(1);
    expect(first.title).toBe("Episode 1 - The Journey's End");
    expect(first.thumbnail).toBe("https://img/ep1.jpg");
    expect(first.titles.anikoto).toBe("Episode 1");
    expect(first.providers.anikoto).toMatchObject({
      available: true,
      episodeId: "anikoto-ep-1",
      servers: { sub: 2, dub: 1, raw: 0 },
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
    expect(third.providers.megaplay.available).toBe(true);
  });

  test("summarizes episode availability, not raw server counts", async () => {
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: true }, deps());

    expect(result.summary).toEqual({
      totalEpisodes: 28,
      anikoto: { sub: 2, dub: 2, raw: 0 },
      megaplay: { sub: 28, dub: 28, raw: 0 },
    });
  });

  test("skips provider probes when probe is false", async () => {
    const result = await getAnimeEpisodes(154587, { provider: "all", probe: false }, deps());

    expect(result.episodes[0].providers.anikoto.servers).toBeNull();
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
    expect(result.episodes[0].providers.megaplay.servers).toEqual({
      sub: 1,
      dub: 1,
      raw: 0,
    });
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
      deps({
        fetchMediaBasic: async () => ({ ...basicMedia, episodes: 60 }),
        getMalMetadata: async () => ({ ...malMetadata, episodes: 60 }),
        getAnikotoEpisodes: async () => longList,
      }),
    );

    expect(result.episodes).toHaveLength(60);
    expect(result.episodes[49].providers.anikoto.servers).not.toBeNull();
    expect(result.episodes[50].providers.anikoto.servers).toBeNull();
  });

  test("lists only aired episodes and hides upcoming ones", async () => {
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
        getMalMetadata: async () => ({ ...malMetadata, episodes: 12 }),
      }),
    );

    // Episodes 6..12 have not aired, so they are not part of the list.
    expect(result.episodes.map((episode) => episode.number)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(result.episodes[4].providers.megaplay.available).toBe(true);
    expect(result.summary.megaplay).toEqual({ sub: 5, dub: 5, raw: 0 });
    // The published total stays in the summary; the list is what aired.
    expect(result.summary.totalEpisodes).toBe(12);
    expect(result.nextAiringEpisode).toEqual({
      episode: 6,
      airingAt: 1,
      timeUntilAiring: 1,
    });
  });

  test("still returns MegaPlay episodes when no provider slug resolves", async () => {
    const result = await getAnimeEpisodes(
      154587,
      { provider: "all", probe: true },
      deps({ getSiteIds: async () => null }),
    );

    expect(result.episodes).toHaveLength(28);
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
  });

  test("defaults to a MegaPlay-based list without title-based provider mapping", async () => {
    let anikotoEpisodesCalled = false;
    let mappingCalls = 0;

    const result = await getAnimeEpisodes(
      154587,
      {},
      deps({
        getSiteIds: async () => {
          mappingCalls += 1;
          return siteIds;
        },
        getAnikotoEpisodes: async () => {
          anikotoEpisodesCalled = true;
          return anikotoEpisodes;
        },
      }),
    );

    expect(result.provider).toBe("megaplay");
    expect(result.probed).toBe(true);
    expect(mappingCalls).toBe(0);
    expect(anikotoEpisodesCalled).toBe(false);
    expect(result.episodes).toHaveLength(28);
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
    expect(result.episodes[0].titles.anikoto).toBeNull();
    expect(result.summary.megaplay).toEqual({ sub: 28, dub: 28, raw: 0 });
  });

  test("enriches episodes with MAL/TMDB metadata and MegaPlay dub availability", async () => {
    const tmdbCalls: Array<[string | null | undefined, number, number | null | undefined]> = [];
    const result = await getAnimeEpisodes(
      154587,
      { provider: "megaplay" },
      deps({
        lookupTmdbEpisode: async (title, number, year) => {
          tmdbCalls.push([title, number, year]);
          return { data: tmdbEpisode, transient: false };
        },
        getMegaPlayEpisodeAvailability: async () => ({ sub: true, dub: false }),
      }),
    );

    // The entry's year disambiguates the TMDB season when the title has no
    // season marker.
    expect(tmdbCalls[0]).toEqual([
      "Frieren: Beyond Journey's End",
      1,
      2023,
    ]);

    const first = result.episodes[0];
    expect(first.title).toBe("The Journey's End");
    expect(first.description).toBe(
      "Frieren and her party finish their journey.",
    );
    expect(first.aired).toBe("2023-09-29");
    expect(first.thumbnail).toBe(
      "https://image.tmdb.org/t/p/w780/still.jpg",
    );
    expect(first.providers.megaplay.servers).toEqual({
      sub: 1,
      dub: 0,
      raw: 0,
    });
    expect(result.summary.megaplay).toEqual({ sub: 28, dub: 0, raw: 0 });
  });

  test("falls back to MAL episode rows when TMDB has no match", async () => {
    const result = await getAnimeEpisodes(
      154587,
      { provider: "megaplay", probe: false },
      deps({
        getMalEpisodes: async () => [
          {
            number: 1,
            title: "MAL title",
            aired: "2023-09-29",
            filler: true,
            recap: true,
          },
        ],
      }),
    );

    expect(result.episodes[0].title).toBe("MAL title");
    expect(result.episodes[0].aired).toBe("2023-09-29");
    expect(result.episodes[0].filler).toBe(true);
    expect(result.episodes[0].recap).toBe(true);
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
        getAnikotoServers: async () => {
          probesCalled = true;
          return anikotoServers;
        },
      }),
    );

    expect(siteIdsCalled).toBe(false);
    expect(providerEpisodesCalled).toBe(false);
    expect(probesCalled).toBe(false);
    expect(result.provider).toBe("megaplay");
    expect(result.probed).toBe(true);
    expect(result.episodes).toHaveLength(28);
    expect(result.episodes[0].providers.megaplay.available).toBe(true);
    expect(result.episodes[0].providers.anikoto.available).toBe(false);
    expect(result.summary.megaplay).toEqual({ sub: 28, dub: 28, raw: 0 });
  });

  test("marks the payload partial when a TMDB lookup is transient", async () => {
    const complete = await loadAnimeEpisodes(
      154587,
      "megaplay",
      true,
      deps({
        lookupTmdbEpisode: async () => ({ data: tmdbEpisode, transient: false }),
      }),
    );
    expect(complete.partial).toBe(false);
    expect(complete.data.episodes).toHaveLength(28);

    const partial = await loadAnimeEpisodes(
      154587,
      "megaplay",
      true,
      deps({
        lookupTmdbEpisode: async (_title, number) =>
          number === 2
            ? { data: null, transient: true }
            : { data: tmdbEpisode, transient: false },
      }),
    );

    expect(partial.partial).toBe(true);
    // A transient lookup still produces a usable list; only the cache TTL for
    // the payload changes.
    expect(partial.data.episodes[1].description).toBeNull();
    expect(partial.data.episodes[0].description).toBe(
      "Frieren and her party finish their journey.",
    );
  });

  test("treats a thrown TMDB lookup as transient instead of failing the list", async () => {
    const result = await loadAnimeEpisodes(
      154587,
      "megaplay",
      true,
      deps({
        lookupTmdbEpisode: async () => {
          throw new Error("socket hang up");
        },
      }),
    );

    expect(result.partial).toBe(true);
    expect(result.data.episodes).toHaveLength(28);
  });

  test("drops episodes whose air date is in the future", async () => {
    const future = new Date(Date.now() + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const past = new Date(Date.now() - 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const result = await loadAnimeEpisodes(
      154587,
      "megaplay",
      false,
      deps({
        lookupTmdbEpisode: async (_title, number) => ({
          data: {
            ...tmdbEpisode,
            episode: number,
            aired: number === 2 ? future : past,
          },
          transient: false,
        }),
      }),
    );

    expect(result.data.episodes.map((episode) => episode.number)).not.toContain(
      2,
    );
    expect(result.data.episodes.map((episode) => episode.number)).toContain(1);
  });

  test("maps and probes Anikoto when it is the requested provider", async () => {
    let mappingSource: string | undefined;
    let megaplayProbes = 0;

    const result = await getAnimeEpisodes(
      154587,
      { provider: "anikoto", probe: true },
      deps({
        getSiteIds: async (_id, source) => {
          mappingSource = source;
          return siteIds;
        },
        getMegaPlayEpisodeAvailability: async () => {
          megaplayProbes += 1;
          return { sub: true, dub: true };
        },
      }),
    );

    expect(mappingSource).toBe("anikoto");
    // MegaPlay availability is the list's own signal, so it is always probed.
    expect(megaplayProbes).toBe(28);
    expect(result.provider).toBe("anikoto");
    expect(result.probed).toBe(true);
    expect(result.episodes[0].providers.anikoto.servers).toEqual({
      sub: 2,
      dub: 1,
      raw: 0,
    });
  });
});

describe("episode cache TTL", () => {
  test("keeps a completed list for 30 days", async () => {
    const entry = await loadAnimeEpisodes(154587, "megaplay", false, deps());

    expect(entry.cacheSeconds).toBe(2_592_000);
  });

  test("expires an airing list with the next episode", async () => {
    const entry = await loadAnimeEpisodes(
      154587,
      "megaplay",
      false,
      deps({
        fetchMediaBasic: async () => ({
          ...basicMedia,
          status: "RELEASING",
          episodes: 12,
          nextAiringEpisode: {
            episode: 6,
            airingAt: 1_796_918_400,
            timeUntilAiring: 86_400,
          },
        }),
        getMalMetadata: async () => ({ ...malMetadata, episodes: 12 }),
      }),
    );

    expect(entry.cacheSeconds).toBe(86_100);
    expect(entry.data.nextAiringEpisode).toEqual({
      episode: 6,
      airingAt: 1_796_918_400,
      timeUntilAiring: 86_400,
    });
  });

  test("falls back to the hourly TTL when an airing show reports no next episode", async () => {
    const entry = await loadAnimeEpisodes(
      154587,
      "megaplay",
      false,
      deps({
        fetchMediaBasic: async () => ({ ...basicMedia, status: "RELEASING" }),
      }),
    );

    expect(entry.cacheSeconds).toBe(3_600);
  });
});
