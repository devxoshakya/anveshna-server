import { describe, expect, test } from "bun:test";
import { getHome } from "../../src/controllers/home.controller";
import { expandedPage, topAiringMedia, upcomingMedia } from "../fixtures";
import type { AniListPageOf, AniListUpcomingMedia } from "../../src/services/anilist";

const upcomingPage: AniListPageOf<AniListUpcomingMedia> = {
  media: [upcomingMedia],
  pageInfo: expandedPage.pageInfo,
};

const topAiringPage = {
  media: [topAiringMedia],
  pageInfo: expandedPage.pageInfo,
};

describe("home controller", () => {
  test("returns only top airing and upcoming", async () => {
    const body = await getHome({
      fetchTopAiring: async () => topAiringPage,
      fetchUpcoming: async () => upcomingPage,
    });

    expect(Object.keys(body.data)).toEqual(["topAiring", "upcoming"]);
    expect(body.data.topAiring).toHaveLength(1);
    expect(body.data.upcoming).toHaveLength(1);
    expect(body.data.topAiring[0]).not.toHaveProperty("alId");
    expect(body.data.topAiring[0].currentEpisode).toBe(10);
    expect(body.data.upcoming[0].startDate).toEqual({
      year: 2027,
      month: 1,
      day: null,
    });
  });

  test("asks for the next season's upcoming anime", async () => {
    let received: { season: string; year: number } | null = null;

    await getHome({
      fetchTopAiring: async () => topAiringPage,
      fetchUpcoming: async (season, year) => {
        received = { season, year };
        return upcomingPage;
      },
    });

    expect(received!.season).toMatch(/^(WINTER|SPRING|SUMMER|FALL)$/);
    expect(received!.year).toBeGreaterThan(2020);
  });
});
