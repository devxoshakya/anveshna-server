import { describe, expect, test } from "bun:test";
import { mapAnimeSummary, mapMediaDetail } from "../../src/mappers/detail";
import { detailMedia, media } from "../fixtures";

describe("mapAnimeSummary", () => {
  test("maps the compact relation/recommendation shape", () => {
    const summary = mapAnimeSummary(media);

    expect(summary.alId).toBe(154587);
    expect(summary.malId).toBe(52991);
    expect(summary.image).toBe("https://img/large.jpg");
    expect(summary.cover).toBe("https://img/banner.jpg");
    expect(summary.releaseDate).toBe("2023-09-29");
    expect(summary.totalEpisodes).toBe(28);
    expect(summary.rating).toBe(91);
  });
});

describe("mapMediaDetail", () => {
  test("maps the 25-field detail contract", () => {
    const detail = mapMediaDetail(detailMedia);

    expect(Object.keys(detail)).toHaveLength(25);
    expect(detail).toMatchObject({
      id: 154587,
      malId: 52991,
      format: "TV",
      status: "FINISHED",
      rating: 91,
      totalEpisodes: 28,
      currentEpisode: 28,
      duration: 24,
      season: "FALL",
      year: 2023,
      countryOfOrigin: "JP",
      isAdult: false,
      siteUrl: "https://anilist.co/anime/154587",
    });
    expect(detail.title).toEqual({
      english: "Frieren: Beyond Journey's End",
      romaji: "Sousou no Frieren",
      userPreferred: "Sousou no Frieren",
    });
    expect(detail.startDate).toEqual({ year: 2023, month: 9, day: 29 });
    expect(detail.endDate).toEqual({ year: 2024, month: 3, day: 22 });
    expect(detail.studios).toEqual([{ name: "MADHOUSE" }]);
    expect(detail.trailer).toEqual({ id: "abc" });
    expect(detail).not.toHaveProperty("characters");
    expect(detail).not.toHaveProperty("mal");
  });

  test("maps the next airing episode and leaves it null when finished", () => {
    expect(mapMediaDetail(detailMedia).nextAiringEpisode).toBeNull();

    const airing = mapMediaDetail({
      ...detailMedia,
      status: "RELEASING",
      nextAiringEpisode: {
        episode: 12,
        airingAt: 1_796_918_400,
        timeUntilAiring: 86_400,
      },
    });

    expect(airing.nextAiringEpisode).toEqual({
      episode: 12,
      airingAt: 1_796_918_400,
      timeUntilAiring: 86_400,
    });
  });

  test("keeps only prequel and sequel relations", () => {
    const detail = mapMediaDetail(detailMedia);

    expect(detail.relations).toHaveLength(1);
    expect(detail.relations[0]).toEqual({
      relationType: "SEQUEL",
      media: {
        id: 180000,
        title: {
          english: "Frieren Season 2",
          romaji: "Frieren Season 2",
          userPreferred: "Frieren Season 2",
        },
        image: "https://img/s2.jpg",
        cover: "https://img/s2-xl.jpg",
        format: "TV",
        year: 2026,
      },
    });
  });

  test("maps recommendations with the compact 9-field media shape", () => {
    const detail = mapMediaDetail(detailMedia);

    expect(detail.recommendations).toHaveLength(1);
    expect(detail.recommendations[0].rating).toBe(100);
    expect(detail.recommendations[0].media).toEqual({
      id: 200000,
      title: {
        english: "Violet Evergarden",
        romaji: "Violet Evergarden",
        userPreferred: "Violet Evergarden",
      },
      image: "https://img/ve.jpg",
      color: "#222222",
      format: "TV",
      status: "FINISHED",
      year: 2018,
      totalEpisodes: 13,
      rating: 86,
    });
  });

  test("sanitizes the description like list responses", () => {
    expect(mapMediaDetail(detailMedia).description).toBe(
      "A story.\n\n(Source: Crunchyroll)",
    );
  });
});
