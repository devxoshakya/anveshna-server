import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { currentSeason } from "../../src/utils/season";
import { homeFeed } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("GET /api/trending", () => {
  test("uses the current UTC season by default", async () => {
    let variables: Record<string, unknown> | null = null;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      variables = (JSON.parse(String(init?.body)) as { variables: Record<string, unknown> })
        .variables;
      return new Response(JSON.stringify({ data: { Page: homeFeed.popular } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const now = currentSeason();
    const response = await app.request("/api/trending");
    expect(response.status).toBe(200);

    expect(variables).toMatchObject({
      page: 1,
      perPage: 21,
      season: now.season,
      year: now.year,
    });

    const body = (await response.json()) as {
      data: unknown[];
      pagination: { perPage: number };
    };
    expect(body.data).toHaveLength(1);
    expect(body.pagination.perPage).toBe(20);
  });

  test("honors explicit season and year", async () => {
    let variables: Record<string, unknown> | null = null;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      variables = (JSON.parse(String(init?.body)) as { variables: Record<string, unknown> })
        .variables;
      return new Response(JSON.stringify({ data: { Page: homeFeed.popular } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const response = await app.request("/api/trending?season=WINTER&year=2020");
    expect(response.status).toBe(200);
    expect(variables).toMatchObject({ season: "WINTER", year: 2020 });
  });

  test("rejects an invalid season", async () => {
    const response = await app.request("/api/trending?season=MONSOON");
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});
