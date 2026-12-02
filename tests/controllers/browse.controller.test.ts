import { describe, expect, test } from "bun:test";
import {
  getTrending,
  searchAnime,
} from "../../src/controllers/browse.controller";
import { currentSeason } from "../../src/utils/season";
import { homeFeed } from "../fixtures";

const page = homeFeed.popular;

describe("browse controller", () => {
  test("defaults trending to the current UTC season and TRENDING_DESC", async () => {
    let received: Record<string, unknown> | null = null;
    const now = currentSeason();

    const body = await getTrending(
      { page: 1, perPage: 21 },
      {
        fetchMediaPage: async (input) => {
          received = input as Record<string, unknown>;
          return page;
        },
      },
    );

    expect(received).toMatchObject({
      page: 1,
      perPage: 21,
      season: now.season,
      year: now.year,
      sort: "TRENDING_DESC",
    });
    expect(body.data).toHaveLength(1);
    expect(body.pagination.page).toBe(1);
  });

  test("honors explicit trending season and year", async () => {
    let received: Record<string, unknown> | null = null;

    await getTrending(
      { page: 2, perPage: 10, season: "WINTER", year: 2020 },
      {
        fetchMediaPage: async (input) => {
          received = input as Record<string, unknown>;
          return page;
        },
      },
    );

    expect(received).toMatchObject({
      page: 2,
      perPage: 10,
      season: "WINTER",
      year: 2020,
    });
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
      {
        fetchMediaPage: async (input) => {
          received = input as Record<string, unknown>;
          return page;
        },
      },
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
      {
        fetchMediaPage: async (input) => {
          received = input as Record<string, unknown>;
          return page;
        },
      },
    );

    expect((received as Record<string, unknown> | null)?.genres).toBeNull();
  });
});
