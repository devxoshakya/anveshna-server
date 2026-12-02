import { describe, expect, test } from "bun:test";
import { getHome } from "../../src/controllers/home.controller";
import { homeFeed } from "../fixtures";

describe("home controller", () => {
  test("builds the five shelves and trending pagination", async () => {
    const body = await getHome(
      { page: 1, perPage: 24 },
      { fetchHomeFeed: async () => homeFeed },
    );

    expect(Object.keys(body.data)).toEqual([
      "trending",
      "popular",
      "topRated",
      "topAiring",
      "upcoming",
    ]);
    expect(body.data.trending).toHaveLength(1);
    expect(body.data.trending[0].title.romaji).toBe("Sousou no Frieren");
    expect(body.pagination).toEqual({
      page: 1,
      perPage: 20,
      hasNextPage: true,
      lastPage: 5,
      total: 100,
    });
  });

  test("passes page and perPage through to AniList", async () => {
    let received: { page: number; perPage: number } | null = null;

    await getHome(
      { page: 3, perPage: 10 },
      {
        fetchHomeFeed: async (page, perPage) => {
          received = { page, perPage };
          return homeFeed;
        },
      },
    );

    expect(received!).toEqual({ page: 3, perPage: 10 });
  });
});
