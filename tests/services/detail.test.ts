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
      fetchMediaMalId: async () => 52991,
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

  test("starts the MAL scrape before the detail payload resolves", async () => {
    let releaseDetail = () => {};
    const detailGate = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    let malStarted = false;

    const pending = getAnimeDetail(154587, {
      fetchMediaDetail: async () => {
        await detailGate;
        return detailMedia;
      },
      fetchMediaMalId: async () => 52991,
      getMalEnrichment: async () => {
        malStarted = true;
        return { malId: 52991, score: 9.1, scoredBy: 1, pictures: [] };
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(malStarted).toBe(true);

    releaseDetail();
    const detail = await pending;
    expect(detail.mal?.score).toBe(9.1);
  });

  test("falls back to the detail payload's MAL id when the id query fails", async () => {
    const requested: Array<number | null> = [];

    const detail = await getAnimeDetail(154587, {
      fetchMediaDetail: async () => detailMedia,
      fetchMediaMalId: async () => {
        throw new Error("anilist down");
      },
      getMalEnrichment: async (malId) => {
        requested.push(malId);
        return { malId: 52991, score: 9.0, scoredBy: 2, pictures: [] };
      },
    });

    expect(requested).toEqual([detailMedia.idMal]);
    expect(detail.mal?.score).toBe(9.0);
  });

  test("returns AniList data when MAL has no matching id", async () => {
    let called = false;

    const detail = await getAnimeDetail(154587, {
      fetchMediaDetail: async () => ({ ...detailMedia, idMal: null }),
      fetchMediaMalId: async () => null,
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
