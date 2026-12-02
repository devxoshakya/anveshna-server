import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { homeFeed } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubPage() {
  let variables: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    variables = (JSON.parse(String(init?.body)) as { variables: Record<string, unknown> })
      .variables;
    return new Response(JSON.stringify({ data: { Page: homeFeed.popular } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return () => variables;
}

describe("GET /api/search", () => {
  test("forwards title, genres, filters and sort", async () => {
    const variables = stubPage();

    const response = await app.request(
      "/api/search?q=frieren&genres=Action,%20Fantasy&season=FALL&year=2023&format=TV&status=FINISHED&sort=SCORE_DESC",
    );
    expect(response.status).toBe(200);

    expect(variables()).toMatchObject({
      page: 1,
      perPage: 17,
      search: "frieren",
      genres: ["Action", "Fantasy"],
      season: "FALL",
      year: 2023,
      format: "TV",
      status: "FINISHED",
      sort: ["SCORE_DESC"],
    });
  });

  test("omits unset GraphQL variables instead of sending nulls", async () => {
    const variables = stubPage();

    const response = await app.request("/api/search");
    expect(response.status).toBe(200);

    expect(variables()).toEqual({
      page: 1,
      perPage: 17,
      sort: ["POPULARITY_DESC"],
    });
  });

  test("rejects an invalid sort", async () => {
    const response = await app.request("/api/search?sort=RANDOM");
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});
