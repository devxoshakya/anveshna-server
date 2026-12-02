import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { homeFeed } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("GET /api/home", () => {
  test("returns the five shelves and sets edge cache headers", async () => {
    let requestBody: Record<string, unknown> | null = null;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ data: homeFeed }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const response = await app.request("/api/home?page=2&perPage=10");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: Record<string, unknown[]>;
      pagination: { page: number };
    };

    expect(Object.keys(body.data)).toEqual([
      "trending",
      "popular",
      "topRated",
      "topAiring",
      "upcoming",
    ]);
    expect(body.data.trending).toHaveLength(1);
    expect(body.pagination.page).toBe(1);
    expect(requestBody).toMatchObject({
      variables: expect.objectContaining({ page: 2, perPage: 10 }),
    });
    expect(response.headers.get("cache-control")).toContain("max-age=300");
  });

  test("rejects perPage above the cap before calling AniList", async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    const response = await app.request("/api/home?perPage=999");
    expect(response.status).toBe(400);

    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("perPage");
    expect(called).toBe(false);
  });
});
