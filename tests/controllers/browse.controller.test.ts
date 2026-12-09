import { describe, expect, test } from "bun:test";
import {
  getPopular,
  getTopRated,
  getTrending,
  searchAnime,
} from "../../src/controllers/browse.controller";
import { currentSeason } from "../../src/utils/season";
import { compactPage, expandedPage, mediaPage } from "../fixtures";

type TestDeps = NonNullable<Parameters<typeof getTrending>[1]>;

function deps(overrides: Partial<TestDeps> = {}): TestDeps {
  const unused = async () => {
    throw new Error("unexpected upstream call");
  };

  return {
    fetchMediaPage: unused as never,
    fetchTrendingCompact: unused as never,
    fetchTrendingExpanded: unused as never,
    fetchPopular: unused as never,
    fetchTopRated: unused as never,
    ...overrides,
  };
}
describe("browse controller", () => {
  test("defaults trending to expanded for the current UTC season", async () => {
    let received: Record<string, unknown> | null = null;
    const now = currentSeason();

    const body = await getTrending(
      { page: 1 },
      deps({
        fetchTrendingExpanded: async (input) => {
          received = input as Record<string, unknown>;
          return expandedPage;
        },
      }),
    );

    expect(received!).toEqual({
      page: 1,
      perPage: 21,
      season: now.season,
      year: now.year,
    });
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: 154587,
      season: "FALL",
      currentEpisode: 28,
    });
    expect(Object.keys(body.data[0])).toHaveLength(15);
    expect(body.pagination.page).toBe(1);
  });

  test("compact trending uses its own fetcher and defaults to 24", async () => {
    let expandedCalled = false;

    const body = await getTrending(
      { page: 2, view: "compact", perPage: 10, season: "WINTER", year: 2020 },
      deps({
        fetchTrendingCompact: async () => compactPage,
        fetchTrendingExpanded: async () => {
          expandedCalled = true;
          return expandedPage;
        },
      }),
    );

    expect(expandedCalled).toBe(false);
    expect(Object.keys(body.data[0])).toHaveLength(9);
    expect(body.data[0]).not.toHaveProperty("genres");

    await getTrending(
      { page: 1, view: "compact" },
      deps({ fetchTrendingCompact: async () => compactPage }),
    );
  });

  test("popular and top rated use their own projections and defaults", async () => {
    let popularArgs: number[] = [];
    let topRatedArgs: number[] = [];

    const popular = await getPopular(
      { page: 1, perPage: 24 },
      deps({
        fetchPopular: async (page, perPage) => {
          popularArgs = [page, perPage];
          return compactPage;
        },
      }),
    );

    const topRated = await getTopRated(
      { page: 2, perPage: 12 },
      deps({
        fetchTopRated: async (page, perPage) => {
          topRatedArgs = [page, perPage];
          return compactPage;
        },
      }),
    );

    expect(popularArgs).toEqual([1, 24]);
    expect(topRatedArgs).toEqual([2, 12]);
    expect(Object.keys(popular.data[0])).toHaveLength(9);
    expect(topRated.pagination.lastPage).toBe(5);
  });

  test("splits genres and forwards every search filter", async () => {
    let received: Record<string, unknown> | null = null;

    await searchAnime(
      {
        page: 1,
        perPage: 17,
        q: "frieren",
        genres: "Action, Fantasy, Adventure",
        season: "FALL",
        year: 2023,
        format: "TV",
        status: "FINISHED",
        sort: "SCORE_DESC",
      },
      deps({
        fetchMediaPage: async (input) => {
          received = input as Record<string, unknown>;
          return mediaPage;
        },
      }),
    );

    expect(received).toMatchObject({
      page: 1,
      perPage: 17,
      search: "frieren",
      genres: ["Action", "Fantasy", "Adventure"],
      season: "FALL",
      year: 2023,
      format: "TV",
      status: "FINISHED",
      sort: "SCORE_DESC",
    });
  });

  test("sends null genres when the filter is empty or absent", async () => {
    let received: Record<string, unknown> | null = null;

    await searchAnime(
      {
        page: 1,
        perPage: 17,
        q: undefined,
        genres: " , ",
        season: undefined,
        year: undefined,
        format: undefined,
        status: undefined,
        sort: "POPULARITY_DESC",
      },
      deps({
        fetchMediaPage: async (input) => {
          received = input as Record<string, unknown>;
          return mediaPage;
        },
      }),
    );

    expect((received as Record<string, unknown> | null)?.genres).toBeNull();
  });
});
