import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { expandedPage, upcomingMedia } from "../fixtures";
import type { AniListPageOf, AniListUpcomingMedia } from "../../src/services/anilist";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const upcomingPage: AniListPageOf<AniListUpcomingMedia> = {
  media: [upcomingMedia],
  pageInfo: expandedPage.pageInfo,
};

describe("GET /api/home", () => {
  test("returns top airing and upcoming from two queries", async () => {
    const operations: string[] = [];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const query = (JSON.parse(String(init?.body)) as { query: string }).query;
      operations.push(query.includes("query Upcoming") ? "upcoming" : "topAiring");
      const Page = query.includes("query Upcoming") ? upcomingPage : expandedPage;
      return new Response(JSON.stringify({ data: { Page } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const response = await app.request("/api/home");
    expect(response.status).toBe(200);
    expect(operations.sort()).toEqual(["topAiring", "upcoming"]);

    const body = (await response.json()) as {
      data: Record<string, unknown[]>;
    };

    expect(Object.keys(body.data)).toEqual(["topAiring", "upcoming"]);
    expect(body.data.topAiring).toHaveLength(1);
    expect(body.data.upcoming).toHaveLength(1);
    expect(response.headers.get("cache-control")).toContain("max-age=21600");
  });
});
