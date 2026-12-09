import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { currentSeason } from "../../src/utils/season";
import { compactPage, expandedPage } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stub() {
  const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    calls.push(body);
    const Page = body.query.includes("query TrendingCompact")
      ? compactPage
      : expandedPage;

    return new Response(JSON.stringify({ data: { Page } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;

  return calls;
}

describe("GET /api/trending", () => {
  test("defaults to expanded for the current UTC season", async () => {
    const calls = stub();
    const now = currentSeason();

    const response = await app.request("/api/trending");
    expect(response.status).toBe(200);

    expect(calls[0].variables).toEqual({
      page: 1,
      perPage: 21,
      season: now.season,
      year: now.year,
    });

    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
      pagination: { perPage: number };
    };
    expect(body.data).toHaveLength(1);
    expect(Object.keys(body.data[0])).toHaveLength(15);
    expect(body.pagination.perPage).toBe(20);
    expect(response.headers.get("cache-control")).toContain("max-age=43200");
  });

  test("compact view uses a different query and defaults to 24", async () => {
    const calls = stub();

    const response = await app.request(
      "/api/trending?view=compact&season=WINTER&year=2020",
    );
    expect(response.status).toBe(200);

    expect(calls[0].query).toContain("query TrendingCompact");
    expect(calls[0].variables).toMatchObject({
      perPage: 24,
      season: "WINTER",
      year: 2020,
    });

    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
    };
    expect(Object.keys(body.data[0])).toHaveLength(9);
    expect(body.data[0]).not.toHaveProperty("season");
  });

  test("rejects an invalid season and view", async () => {
    for (const query of ["season=MONSOON", "view=full"]) {
      const response = await app.request(`/api/trending?${query}`);
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
  });
});
