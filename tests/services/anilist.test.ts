import { afterEach, describe, expect, test } from "bun:test";
import {
  fetchMediaBasic,
  fetchMediaDetail,
  fetchMediaPage,
  fetchPopular,
  fetchTopAiring,
  fetchTopRated,
  fetchTrendingCompact,
  fetchTrendingExpanded,
  fetchUpcoming,
  NotFoundError,
  UpstreamError,
} from "../../src/services/anilist";
import {
  basicMedia,
  compactPage,
  detailMedia,
  expandedPage,
  mediaPage,
} from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

type RequestBody = { query: string; variables: Record<string, unknown> };

function stub(data: unknown, status = 200, capture?: (body: RequestBody) => void) {
  globalThis.fetch = (async (
    _input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    capture?.(JSON.parse(String(init?.body)) as RequestBody);
    return new Response(JSON.stringify({ data }), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("AniList service", () => {
  test("top airing asks for six with a dedicated query", async () => {
    let body: RequestBody | null = null;
    stub({ Page: expandedPage }, 200, (captured) => (body = captured));

    await fetchTopAiring();

    expect(body!.variables).toEqual({ perPage: 6 });
    expect(body!.query).toContain("query TopAiring");
    expect(body!.query).toContain("status: RELEASING");
  });

  test("upcoming sends the next season and year", async () => {
    let body: RequestBody | null = null;
    stub({ Page: expandedPage }, 200, (captured) => (body = captured));

    await fetchUpcoming("WINTER", 2027);

    expect(body!.variables).toEqual({ perPage: 6, season: "WINTER", year: 2027 });
    expect(body!.query).toContain("status: NOT_YET_RELEASED");
  });

  test("compact and expanded trending use distinct selection sets", async () => {
    const queries: string[] = [];
    stub({ Page: compactPage }, 200, (body) => queries.push(body.query));

    await fetchTrendingCompact({ page: 1, perPage: 24, season: "FALL", year: 2026 });
    await fetchTrendingExpanded({ page: 1, perPage: 21, season: "FALL", year: 2026 });

    expect(queries[0]).toContain("query TrendingCompact");
    expect(queries[0]).not.toContain("genres");
    expect(queries[1]).toContain("query TrendingExpanded");
    expect(queries[1]).toContain("genres");
  });

  test("popular and top rated keep their own sort order", async () => {
    const queries: string[] = [];
    stub({ Page: compactPage }, 200, (body) => queries.push(body.query));

    await fetchPopular(1, 24);
    await fetchTopRated(1, 24);

    expect(queries[0]).toContain("query Popular");
    expect(queries[0]).toContain("sort: [POPULARITY_DESC]");
    expect(queries[1]).toContain("query TopRated");
    expect(queries[1]).toContain("sort: [SCORE_DESC]");
  });

  test("rejects an empty page", async () => {
    stub({ Page: null });

    await expect(fetchTopAiring()).rejects.toBeInstanceOf(UpstreamError);
  });

  test("fetchMediaPage omits unset filters and wraps sort", async () => {
    let body: RequestBody | null = null;
    stub({ Page: mediaPage }, 200, (captured) => (body = captured));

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
    stub({ Page: null });

    await expect(fetchMediaPage({ page: 1, perPage: 17 })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });

  test("fetchMediaBasic returns media and maps a missing id to 404", async () => {
    stub({ Media: basicMedia });
    expect((await fetchMediaBasic(154587)).id).toBe(154587);

    stub({ Media: null });
    await expect(fetchMediaBasic(1)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("fetchMediaDetail sends only the id and selects no character data", async () => {
    let body: RequestBody | null = null;
    stub({ Media: detailMedia }, 200, (captured) => (body = captured));

    const result = await fetchMediaDetail(154587);

    expect(result.id).toBe(154587);
    expect(body!.variables).toEqual({ id: 154587 });
    expect(body!.query).toContain("recommendations");
    expect(body!.query).toContain(
      "nextAiringEpisode { episode airingAt timeUntilAiring }",
    );
    expect(body!.query).not.toContain("characters");
    expect(body!.query).not.toContain("tags");
  });

  test("retries a rate limit once when Retry-After is a short wait", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ errors: [{ message: "slow down" }] }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "0" },
        });
      }
      return new Response(JSON.stringify({ data: { Page: compactPage } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const page = await fetchPopular(1, 24);

    expect(calls).toBe(2);
    expect(page.media).toHaveLength(1);
  });

  test("does not hold the request for a long Retry-After", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ errors: [{ message: "slow down" }] }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "60" },
      });
    }) as unknown as typeof fetch;

    await expect(fetchPopular(1, 24)).rejects.toBeInstanceOf(UpstreamError);
    expect(calls).toBe(1);
  });

  test("fetchMediaDetail maps a missing id to 404", async () => {
    stub({ Media: null });

    await expect(fetchMediaDetail(1)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("AniList errors become UpstreamError", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ errors: [{ message: "bad request" }] }), {
        status: 400,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;

    await expect(fetchMediaPage({ page: 1, perPage: 17 })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });
});
