import { describe, expect, test } from "bun:test";
import { getAnimeDetail } from "../../src/services/detail";
import { detailMedia } from "../fixtures";

describe("getAnimeDetail", () => {
  test("merges AniList detail with MAL score and pictures", async () => {
    let requestedMalId: number | null | undefined;

    const detail = await getAnimeDetail(154587, {
      fetchMediaDetail: async (id) => {
        expect(id).toBe(154587);
        return detailMedia;
      },
      getMalEnrichment: async (malId) => {
        requestedMalId = malId;
        return {
          malId: 52991,
          score: 9.24,
          scoredBy: 957611,
          pictures: [
            {
              image: "https://cdn.myanimelist.net/images/anime/1.jpg",
              thumbnail: null,
            },
          ],
        };
      },
    });

    expect(requestedMalId).toBe(52991);
    expect(detail.id).toBe(154587);
    expect(detail.mal?.score).toBe(9.24);
    expect(detail.mal?.pictures).toHaveLength(1);
    expect(detail.characters.items).toHaveLength(1);
  });

  test("returns AniList data when MAL has no matching id", async () => {
    let called = false;

    const detail = await getAnimeDetail(154587, {
      fetchMediaDetail: async () => ({ ...detailMedia, idMal: null }),
      getMalEnrichment: async () => {
        called = true;
        return null;
      },
    });

    expect(called).toBe(true);
    expect(detail.malId).toBeNull();
    expect(detail.mal).toBeNull();
  });
});
