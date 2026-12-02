import { afterEach, describe, expect, test } from "bun:test";
import {
  fetchHomeFeed,
  fetchMediaBasic,
  fetchMediaDetail,
  fetchMediaPage,
  NotFoundError,
  UpstreamError,
} from "../../src/services/anilist";
import { basicMedia, detailMedia, homeFeed } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stub(data: unknown, status = 200) {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
}

describe("AniList service", () => {
  test("fetchHomeFeed sends one request with the shelf size and seasons", async () => {
    let body: { variables: Record<string, unknown> } | null = null;
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      body = JSON.parse(String(init?.body)) as {
        variables: Record<string, unknown>;
      };
      return new Response(JSON.stringify({ data: homeFeed }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const result = await fetchHomeFeed(2, 10);

    expect(result.trending.media).toHaveLength(1);
    expect(body!.variables).toMatchObject({
      page: 2,
      perPage: 10,
      shelfPerPage: 6,
    });
  });

  test("fetchHomeFeed rejects incomplete shelves", async () => {
    stub({ data: { ...homeFeed, upcoming: null } });

    await expect(fetchHomeFeed(1, 24)).rejects.toThrow(
      "incomplete home feed",
    );
  });

  test("fetchMediaPage omits unset filters and wraps sort", async () => {
    let body: { variables: Record<string, unknown> } | null = null;
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      body = JSON.parse(String(init?.body)) as {
        variables: Record<string, unknown>;
      };
      return new Response(JSON.stringify({ data: { Page: homeFeed.popular } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    await fetchMediaPage({
      page: 1,
      perPage: 17,
      search: "frieren",
      genres: ["Action", "Fantasy"],
      sort: "SCORE_DESC",
    });

    expect(body!.variables).toEqual({
      page: 1,
      perPage: 17,
      search: "frieren",
      genres: ["Action", "Fantasy"],
      sort: ["SCORE_DESC"],
    });
  });

  test("fetchMediaPage rejects an empty page", async () => {
    stub({ data: { Page: null } });

    await expect(fetchMediaPage({ page: 1, perPage: 17 })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });

  test("fetchMediaBasic returns media and maps a missing id to 404", async () => {
    stub({ data: { Media: basicMedia } });
    expect((await fetchMediaBasic(154587)).id).toBe(154587);

    stub({ data: { Media: null } });
    await expect(fetchMediaBasic(1)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("fetchMediaDetail defaults character and recommendation limits", async () => {
    let body: { variables: Record<string, unknown> } | null = null;
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      body = JSON.parse(String(init?.body)) as {
        variables: Record<string, unknown>;
      };
      return new Response(JSON.stringify({ data: { Media: detailMedia } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const result = await fetchMediaDetail(154587);

    expect(result.characters?.edges).toHaveLength(1);
    expect(body!.variables).toMatchObject({
      id: 154587,
      charactersPage: 1,
      charactersPerPage: 25,
      recommendationsPerPage: 12,
    });
  });

  test("fetchMediaDetail maps a missing id to 404", async () => {
    stub({ data: { Media: null } });

    await expect(fetchMediaDetail(1)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("AniList errors become UpstreamError", async () => {
    stub({ errors: [{ message: "rate limited" }] }, 429);

    await expect(fetchMediaPage({ page: 1, perPage: 17 })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });
});
