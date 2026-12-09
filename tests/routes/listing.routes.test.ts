import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { compactPage } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stub() {
  const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(
      JSON.parse(String(init?.body)) as {
        query: string;
        variables: Record<string, unknown>;
      },
    );
    return new Response(JSON.stringify({ data: { Page: compactPage } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;

  return calls;
}

describe("GET /api/popular", () => {
  test("returns nine fields with pagination and popularity sort", async () => {
    const calls = stub();

    const response = await app.request("/api/popular?page=3&perPage=12");
    expect(response.status).toBe(200);

    expect(calls[0].variables).toEqual({ page: 3, perPage: 12 });
    expect(calls[0].query).toContain("sort: [POPULARITY_DESC]");

    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
      pagination: Record<string, unknown>;
    };
    expect(Object.keys(body.data[0])).toHaveLength(9);
    expect(body.pagination).toEqual({
      page: 1,
      perPage: 20,
      hasNextPage: true,
      lastPage: 5,
      total: 100,
    });
    expect(response.headers.get("cache-control")).toContain("max-age=604800");
  });
});

describe("GET /api/top-rated", () => {
  test("returns nine fields with score sort", async () => {
    const calls = stub();

    const response = await app.request("/api/top-rated");
    expect(response.status).toBe(200);

    expect(calls[0].variables).toEqual({ page: 1, perPage: 24 });
    expect(calls[0].query).toContain("sort: [SCORE_DESC]");

    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
    };
    expect(Object.keys(body.data[0])).toHaveLength(9);
    expect(body.data[0].rating).toBe(91);
  });
});
