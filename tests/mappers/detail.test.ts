import { describe, expect, test } from "bun:test";
import { mapAnimeSummary, mapMediaDetail } from "../../src/mappers/detail";
import type { MalEnrichment } from "../../src/providers/mal";
import { detailMedia, media } from "../fixtures";

const mal: MalEnrichment = {
  malId: 52991,
  score: 9.24,
  scoredBy: 957611,
  pictures: [
    { image: "https://cdn.myanimelist.net/images/anime/1.jpg", thumbnail: null },
  ],
};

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
  test("maps every detail-page section", () => {
    const detail = mapMediaDetail(detailMedia, mal);

    expect(detail.bannerImage).toBe("https://img/banner.jpg");
    expect(detail.endDate).toBe("2024-03-22");
    expect(detail.source).toBe("MANGA");
    expect(detail.countryOfOrigin).toBe("JP");
    expect(detail.favourites).toBe(100000);
    expect(detail.synonyms).toEqual(["Frieren at the Funeral"]);

    expect(detail.tags).toHaveLength(1);
    expect(detail.tags[0].name).toBe("Magic");
    expect(detail.tags[0].isMediaSpoiler).toBe(false);

    expect(detail.studios).toEqual([
      {
        id: 11,
        name: "MADHOUSE",
        siteUrl: "https://anilist.co/studio/11",
        isMain: true,
      },
    ]);

    expect(detail.relations[0].relationType).toBe("SEQUEL");
    expect(detail.relations[0].media.title.romaji).toBe("Frieren Season 2");

    expect(detail.characters.hasNextPage).toBe(true);
    expect(detail.characters.items[0].role).toBe("MAIN");
    expect(detail.characters.items[0].name.full).toBe("Frieren");
    expect(detail.characters.items[0].voiceActors[0].name).toBe(
      "Atsumi Tanezaki",
    );

    expect(detail.recommendations[0].rating).toBe(100);
    expect(detail.recommendations[0].media.title.romaji).toBe(
      "Violet Evergarden",
    );

    expect(detail.externalLinks[0].site).toBe("Official Site");
    expect(detail.streamingEpisodes).toHaveLength(2);
    expect(detail.rankings[0].rank).toBe(1);
    expect(detail.mal?.score).toBe(9.24);
    expect(detail.mal?.pictures).toHaveLength(1);
  });

  test("handles a missing MAL payload", () => {
    const detail = mapMediaDetail(detailMedia, null);
    expect(detail.mal).toBeNull();
  });

  test("sanitizes the description like list responses", () => {
    expect(mapMediaDetail(detailMedia, null).description).toBe(
      "A story.\n\n(Source: Crunchyroll)",
    );
  });
});
