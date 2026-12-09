import { describe, expect, test } from "bun:test";
import { getAnimeDetail } from "../../src/services/detail";
import { detailMedia } from "../fixtures";

describe("getAnimeDetail", () => {
  test("fetches one AniList payload and maps it", async () => {
    const ids: number[] = [];

    const detail = await getAnimeDetail(154587, {
      fetchMediaDetail: async (id) => {
        ids.push(id);
        return detailMedia;
      },
    });

    expect(ids).toEqual([154587]);
    expect(detail.id).toBe(154587);
    expect(detail.malId).toBe(52991);
    expect(detail.relations).toHaveLength(1);
    expect(detail.recommendations).toHaveLength(1);
  });

  test("passes a missing AniList id through as a 404", async () => {
    const { NotFoundError } = await import("../../src/services/anilist");

    await expect(
      getAnimeDetail(1, {
        fetchMediaDetail: async () => {
          throw new NotFoundError("nope");
        },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
