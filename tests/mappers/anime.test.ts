import { describe, expect, test } from "bun:test";
import type { AniListMedia } from "../../src/services/anilist";
import { mapAnime, toPagination } from "../../src/mappers/anime";

const media: AniListMedia = {
  id: 154587,
  idMal: 52991,
  title: {
    romaji: "Sousou no Frieren",
    english: "Frieren: Beyond Journey's End",
    native: "葬送のフリーレン",
    userPreferred: "Sousou no Frieren",
  },
  description: "A story.<br><br>(Source: Crunchyroll)",
  coverImage: {
    extraLarge: "https://img/extra-large.jpg",
    large: "https://img/large.jpg",
    color: "#e4a15d",
  },
  bannerImage: "https://img/banner.jpg",
  type: "ANIME",
  format: "TV",
  status: "FINISHED",
  season: "FALL",
  seasonYear: 2023,
  startDate: { year: 2023, month: 9, day: 29 },
  episodes: 28,
  duration: 24,
  averageScore: 91,
  meanScore: 90,
  popularity: 450000,
  genres: ["Adventure", "Drama", "Fantasy"],
  isAdult: false,
  nextAiringEpisode: { episode: 10, airingAt: 1, timeUntilAiring: 1 },
  trailer: { id: "abc", site: "youtube", thumbnail: "https://img/thumb.jpg" },
  siteUrl: "https://anilist.co/anime/154587",
};

describe("mapAnime", () => {
  test("maps only the fields the API exposes", () => {
    const anime = mapAnime(media);

    expect(anime.alId).toBe(154587);
    expect(anime.malId).toBe(52991);
    expect(anime.title.english).toBe("Frieren: Beyond Journey's End");
    expect(anime.image).toBe("https://img/large.jpg");
    expect(anime.cover).toBe("https://img/banner.jpg");
    expect(anime.coverImage).toBe("https://img/large.jpg");
    expect(anime.color).toBe("#e4a15d");
    expect(anime.releaseDate).toBe("2023-09-29");
    expect(anime.year).toBe(2023);
    expect(anime.currentEpisode).toBe(9);
    expect(anime.totalEpisodes).toBe(28);
    expect(anime.rating).toBe(91);
    expect(anime.genres).toEqual(["Adventure", "Drama", "Fantasy"]);
  });

  test("strips upstream HTML from descriptions", () => {
    expect(mapAnime(media).description).toBe(
      "A story.\n\n(Source: Crunchyroll)",
    );
  });

  test("falls back to total episodes for finished shows", () => {
    const finished = mapAnime({ ...media, nextAiringEpisode: null });
    expect(finished.currentEpisode).toBe(28);
  });

  test("uses partial start dates as-is", () => {
    expect(
      mapAnime({ ...media, startDate: { year: 2023, month: null, day: null } })
        .releaseDate,
    ).toBe("2023");
    expect(
      mapAnime({ ...media, startDate: { year: 2023, month: 9, day: null } })
        .releaseDate,
    ).toBe("2023-09");
  });
});

describe("toPagination", () => {
  test("maps the AniList page info", () => {
    expect(
      toPagination({
        currentPage: 2,
        hasNextPage: true,
        lastPage: 5,
        perPage: 20,
        total: 100,
      }),
    ).toEqual({
      page: 2,
      perPage: 20,
      hasNextPage: true,
      lastPage: 5,
      total: 100,
    });
  });
});
