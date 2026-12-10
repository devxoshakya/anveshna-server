import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { detailMedia } from "../fixtures";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubMedia(media: unknown, status = 200) {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ data: { Media: media } }), {
      status,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
}

describe("GET /api/anime/:id", () => {
  test("returns the 24-field detail payload in one AniList request", async () => {
    stubMedia({ ...detailMedia, idMal: null });

    const response = await app.request("/api/anime/154587");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        id: number;
        malId: number | null;
        studios: unknown[];
        relations: unknown[];
        recommendations: unknown[];
      };
    };

    expect(body.data.id).toBe(154587);
    expect(body.data.malId).toBeNull();
    expect(body.data.studios).toEqual([{ name: "MADHOUSE" }]);
    expect(body.data.relations).toHaveLength(1);
    expect(body.data.recommendations).toHaveLength(1);
    expect(response.headers.get("cache-control")).toContain("max-age=21600");
  });

  test("returns the next airing episode and shortens the cache for it", async () => {
    const airingAt = Math.floor(Date.now() / 1_000) + 3_600;
    stubMedia({
      ...detailMedia,
      status: "RELEASING",
      nextAiringEpisode: {
        episode: 3,
        airingAt,
        timeUntilAiring: 3_600,
      },
    });

    const response = await app.request("/api/anime/154587");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        nextAiringEpisode: {
          episode: number;
          airingAt: number;
          timeUntilAiring: number;
        } | null;
      };
    };

    expect(body.data.nextAiringEpisode?.episode).toBe(3);
    expect(body.data.nextAiringEpisode?.airingAt).toBe(airingAt);
    // Recomputed from airingAt on every response.
    expect(body.data.nextAiringEpisode?.timeUntilAiring).toBeLessThanOrEqual(
      3_600,
    );
    expect(body.data.nextAiringEpisode?.timeUntilAiring).toBeGreaterThan(3_000);

    const maxAge = Number(
      response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1],
    );
    expect(maxAge).toBeLessThanOrEqual(3_300);
    expect(maxAge).toBeGreaterThan(3_000);
  });

  test("returns 404 when AniList has no media", async () => {
    stubMedia(null);

    const response = await app.request("/api/anime/999999");
    expect(response.status).toBe(404);

    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("NOT_FOUND");
  });

  test("returns 502 when AniList fails", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ errors: [{ message: "upstream down" }] }), {
        status: 500,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;

    const response = await app.request("/api/anime/154587");
    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UPSTREAM_ERROR");
  });

  test("rejects a non-numeric ID", async () => {
    const response = await app.request("/api/anime/not-an-id");
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("anime episode routes", () => {
  test("registers the episodes and streams paths in OpenAPI", async () => {
    const response = await app.request("/openapi.json");
    const spec = (await response.json()) as { paths: Record<string, unknown> };

    expect(spec.paths["/api/anime/{id}"]).toBeDefined();
    expect(spec.paths["/api/anime/{id}/episodes"]).toBeDefined();
    expect(spec.paths["/api/anime/{id}/episodes/{ep}/streams"]).toBeDefined();
  });

  test("rejects an invalid episode number", async () => {
    const response = await app.request(
      "/api/anime/154587/episodes/0/streams",
    );
    expect(response.status).toBe(400);
  });

  test("rejects an invalid stream type", async () => {
    const response = await app.request(
      "/api/anime/154587/episodes/1/streams?type=commentary",
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects an invalid episode provider", async () => {
    const response = await app.request(
      "/api/anime/154587/episodes?provider=animeheaven",
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects an invalid probe flag", async () => {
    const response = await app.request(
      "/api/anime/154587/episodes?probe=maybe",
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  test("rejects an invalid stream provider", async () => {
    const response = await app.request(
      "/api/anime/154587/episodes/1/streams?provider=animeheaven",
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});
