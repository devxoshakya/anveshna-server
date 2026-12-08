import { beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * Network-level tests for the TMDB provider. axios is replaced with a routing
 * stub before the module is imported, so no request leaves the process.
 */

type Handler = () => any;

process.env.CACHE_DISABLED = "1";

const calls: string[] = [];
let routes: Record<string, Handler> = {};

const axiosGet = mock(async (url: string) => {
  const path = url.replace("https://api.themoviedb.org/3", "");
  calls.push(path);
  const handler = routes[path];
  if (handler) return handler();

  const error: any = new Error(`TMDB 404 for ${path}`);
  error.response = { status: 404, data: { status_message: "Not found" } };
  throw error;
});

mock.module("axios", () => ({ default: { get: axiosGet } }));

const { getTmdbEpisodeData } = await import("../../src/providers/tmdb");
const { setProviderCacheStore } = await import("../../src/providers/cache");

process.env.TMDB_API_KEY = "test-key";

const episodeCalls = () =>
  calls.filter((path) => path.includes("/episode/")).length;

const seasonCalls = (season: number) =>
  calls.filter((path) => path === `/tv/1/season/${season}`).length;

const search = () => ({
  data: { results: [{ id: 1, name: "Test Anime", genre_ids: [16] }] },
});

const still = (name: string, airDate: string) => ({
  data: {
    name,
    overview: `${name} overview`,
    still_path: `/still-${name}.jpg`,
    air_date: airDate,
  },
});

beforeEach(() => {
  calls.length = 0;
  routes = {};
  const values = new Map<string, unknown>();
  setProviderCacheStore({
    get: <T>(key: string) => Promise.resolve(values.get(key) as T | undefined),
    set: async (key, value) => {
      values.set(key, value);
    },
  });
});

test("shares one in-flight request for identical episode builds", async () => {
  routes = {
    "/search/tv": search,
    "/tv/1": () => ({
      data: {
        seasons: [
          { season_number: 1, episode_count: 12, air_date: "2024-01-07" },
        ],
      },
    }),
    "/tv/1/season/1/episode/1": () =>
      still("Shared Inflight", "2024-01-07"),
  };

  const [first, second] = await Promise.all([
    getTmdbEpisodeData("Test Anime", 1, 2024),
    getTmdbEpisodeData("Test Anime", 1, 2024),
  ]);

  expect(first?.title).toBe("Shared Inflight");
  expect(second?.title).toBe("Shared Inflight");
  expect(calls.filter((path) => path === "/search/tv")).toHaveLength(1);
  expect(episodeCalls()).toBe(1);
});

describe("getTmdbEpisodeData season-year lookup", () => {  test("resolves a season whose listing has no air date", async () => {
    routes = {
      "/search/tv": search,
      "/tv/1": () => ({
        data: {
          seasons: [
            { season_number: 1, episode_count: 12, air_date: "2023-01-08" },
            { season_number: 2, episode_count: 12, air_date: null },
          ],
        },
      }),
      "/tv/1/season/2": () => ({
        data: { air_date: "2024-04-07", episodes: [] },
      }),
      "/tv/1/season/2/episode/1": () => still("Split Cour Premiere", "2024-04-07"),
    };

    const data = await getTmdbEpisodeData("Test Anime", 1, 2024);

    expect(data).toMatchObject({
      title: "Split Cour Premiere",
      aired: "2024-04-07",
      season: 2,
      episode: 1,
    });
    expect(seasonCalls(2)).toBe(1);
    expect(calls).toContain("/tv/1/season/2/episode/1");
    expect(calls).not.toContain("/tv/1/season/1/episode/1");
  });

  test("caches the looked-up season year across episodes", async () => {
    routes = {
      "/search/tv": search,
      "/tv/1": () => ({
        data: {
          seasons: [
            { season_number: 1, episode_count: 12, air_date: "2023-01-08" },
            { season_number: 2, episode_count: 12, air_date: null },
          ],
        },
      }),
      "/tv/1/season/2": () => ({
        data: { air_date: "2024-04-07", episodes: [] },
      }),
      "/tv/1/season/2/episode/1": () => still("Ep 1", "2024-04-07"),
      "/tv/1/season/2/episode/2": () => still("Ep 2", "2024-04-14"),
    };

    await getTmdbEpisodeData("Test Anime", 1, 2024);
    const second = await getTmdbEpisodeData("Test Anime", 2, 2024);

    expect(second?.title).toBe("Ep 2");
    expect(second?.season).toBe(2);
    expect(seasonCalls(2)).toBe(1);
  });
});

describe("getTmdbEpisodeData failure caching", () => {
  const routesFor = (episodeHandler: Handler) => ({
    "/search/tv": search,
    "/tv/1": () => ({
      data: { seasons: [{ season_number: 1, episode_count: 12, air_date: "2024-01-07" }] },
    }),
    "/tv/1/season/1/episode/1": episodeHandler,
  });

  test("retries after a network failure instead of caching null", async () => {
    let fail = true;
    routes = routesFor(() => {
      if (fail) {
        const error: any = new Error("socket hang up");
        error.code = "ECONNRESET";
        throw error;
      }
      return still("Recovered", "2024-01-07");
    });

    expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
    const failedCalls = episodeCalls();
    expect(failedCalls).toBeGreaterThan(0);

    fail = false;
    const retried = await getTmdbEpisodeData("Test Anime", 1, 2024);

    expect(retried?.title).toBe("Recovered");
    // The null was not cached, so the lookup ran again.
    expect(episodeCalls()).toBeGreaterThan(failedCalls);
  });

  test("caches a 404 as no data", async () => {
    routes = routesFor(() => {
      const error: any = new Error("TMDB 404");
      error.response = { status: 404 };
      throw error;
    });

    expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
    const firstCalls = episodeCalls();

    expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
    expect(episodeCalls()).toBe(firstCalls);
  });
});

describe("getTmdbEpisodeData transient HTTP failures", () => {
  const routesFor = (episodeHandler: Handler) => ({
    "/search/tv": search,
    "/tv/1": () => ({
      data: { seasons: [{ season_number: 1, episode_count: 12, air_date: "2024-01-07" }] },
    }),
    "/tv/1/season/1/episode/1": episodeHandler,
  });

  const httpError = (status: number, headers: Record<string, string> = {}) => () => {
    const error: any = new Error(`TMDB ${status}`);
    error.response = { status, headers, data: { status_message: `HTTP ${status}` } };
    throw error;
  };

  for (const status of [429, 500, 502, 503, 504]) {
    test(`retries and does not cache a ${status}`, async () => {
      let fail = true;
      routes = routesFor(() => {
        if (fail) httpError(status)();
        return still("Recovered", "2024-01-07");
      });

      expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
      const failedCalls = episodeCalls();
      expect(failedCalls).toBeGreaterThanOrEqual(3);

      fail = false;
      const retried = await getTmdbEpisodeData("Test Anime", 1, 2024);

      expect(retried?.title).toBe("Recovered");
      expect(episodeCalls()).toBeGreaterThan(failedCalls);
    });
  }

  test("accepts an episode that only has an overview", async () => {
    routes = routesFor(() => ({
      data: { name: null, overview: "Only an overview so far.", still_path: null, air_date: "2024-01-07" },
    }));

    const data = await getTmdbEpisodeData("Test Anime", 1, 2024);

    expect(data).toMatchObject({
      title: null,
      description: "Only an overview so far.",
      thumbnail: null,
    });
  });

  test("still treats a fully empty episode as no data", async () => {
    routes = routesFor(() => ({
      data: { name: "", overview: "", still_path: null, air_date: null },
    }));

    expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
  });
});

describe("getTmdbEpisodeData upstream failures", () => {
  test("does not cache a failed show search", async () => {
    let searchFails = true;
    routes = {
      "/search/tv": () => {
        if (searchFails) {
          const error: any = new Error("socket hang up");
          error.code = "ECONNRESET";
          throw error;
        }
        return search();
      },
      "/tv/1": () => ({
        data: { seasons: [{ season_number: 1, episode_count: 12, air_date: "2024-01-07" }] },
      }),
      "/tv/1/season/1/episode/1": () => still("Recovered", "2024-01-07"),
    };

    expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
    searchFails = false;

    const data = await getTmdbEpisodeData("Test Anime", 1, 2024);

    expect(data?.title).toBe("Recovered");
    expect(
      calls.filter((path) => path === "/search/tv").length,
    ).toBe(3);
  });

  test("does not cache an episode result when the season list failed", async () => {
    let seasonFails = true;
    routes = {
      "/search/tv": search,
      "/tv/1": () => {
        if (seasonFails) {
          const error: any = new Error("TMDB 503");
          error.response = { status: 503, headers: {} };
          throw error;
        }
        return {
          data: { seasons: [{ season_number: 1, episode_count: 12, air_date: "2024-01-07" }] },
        };
      },
      "/tv/1/season/1/episode/1": () => still("Recovered", "2024-01-07"),
    };

    expect(await getTmdbEpisodeData("Test Anime", 1, 2024)).toBeNull();
    expect(episodeCalls()).toBe(0);

    seasonFails = false;
    const data = await getTmdbEpisodeData("Test Anime", 1, 2024);

    expect(data?.title).toBe("Recovered");
  });
});

describe("getTmdbEpisodeData multi-part fallback", () => {
  test("maps a part-2 entry to the episodes that aired that year", async () => {
    const seasonFour = [
      ...Array.from({ length: 16 }, (_, index) => ({
        episode_number: index + 1,
        air_date: index < 13 ? "2020-12-07" : "2021-03-29",
      })),
      ...Array.from({ length: 12 }, (_, index) => ({
        episode_number: index + 17,
        air_date: "2022-01-10",
      })),
    ];

    routes = {
      "/search/tv": search,
      "/tv/1": () => ({
        data: {
          seasons: [
            { season_number: 1, episode_count: 25, air_date: "2013-04-07" },
            { season_number: 4, episode_count: 28, air_date: "2020-12-07" },
          ],
        },
      }),
      "/tv/1/season/4": () => ({ data: { air_date: "2020-12-07", episodes: seasonFour } }),
      "/tv/1/season/4/episode/17": () => still("The Other Side of the Sea", "2022-01-10"),
    };

    const data = await getTmdbEpisodeData("Test Anime", 1, 2022);

    expect(data).toMatchObject({
      title: "The Other Side of the Sea",
      aired: "2022-01-10",
      season: 4,
      episode: 17,
    });
    expect(seasonCalls(4)).toBe(1);
  });

  test("does not guess when the slice would start at episode 1", async () => {
    routes = {
      "/search/tv": search,
      "/tv/1": () => ({
        data: {
          seasons: [
            { season_number: 1, episode_count: 25, air_date: "2013-04-07" },
            { season_number: 4, episode_count: 28, air_date: "2020-12-07" },
          ],
        },
      }),
      "/tv/1/season/4": () => ({
        data: {
          air_date: "2020-12-07",
          episodes: Array.from({ length: 28 }, (_, index) => ({
            episode_number: index + 1,
            air_date: "2022-01-10",
          })),
        },
      }),
    };

    expect(await getTmdbEpisodeData("Test Anime", 1, 2022)).toBeNull();
    expect(calls).not.toContain("/tv/1/season/4/episode/1");
  });
});
