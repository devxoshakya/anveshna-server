import { describe, expect, test } from "bun:test";
import app from "../src/index";

describe("app wiring", () => {
  test("serves the OpenAPI document for every endpoint", async () => {
    const response = await app.request("/openapi.json");
    expect(response.status).toBe(200);

    const spec = (await response.json()) as {
      paths: Record<string, unknown>;
    };

    expect(spec.paths["/api/home"]).toBeDefined();
    expect(spec.paths["/api/trending"]).toBeDefined();
    expect(spec.paths["/api/popular"]).toBeDefined();
    expect(spec.paths["/api/top-rated"]).toBeDefined();
    expect(spec.paths["/api/search"]).toBeDefined();
    expect(spec.paths["/api/proxy/hls"]).toBeDefined();
    expect(spec.paths["/api/proxy/subtitle"]).toBeDefined();
    expect(spec.paths["/api/proxy/segment"]).toBeDefined();
    expect(spec.paths["/api/proxy/video"]).toBeDefined();
  });

  test("compresses JSON responses when the client accepts gzip", async () => {
    const response = await app.request("/openapi.json", {
      headers: { "Accept-Encoding": "gzip" },
    });
    expect(response.headers.get("Content-Encoding")).toBe("gzip");

    const body = await new Response(
      response.body!.pipeThrough(new DecompressionStream("gzip")),
    ).text();
    expect(JSON.parse(body).paths["/api/home"]).toBeDefined();
  });

  test("does not let a cached spec hide newly added endpoints", async () => {
    const spec = await app.request("/openapi.json");
    expect(spec.headers.get("Cache-Control")).toBe("no-store");

    const docs = await app.request("/docs");
    expect(docs.headers.get("Cache-Control")).toBe("no-store");
  });

  test("serves the Scalar docs page", async () => {
    const response = await app.request("/docs");
    expect(response.status).toBe(200);

    const html = await response.text();
    expect(html).toContain("Anveshna API");
    expect(html).toContain("elysiajs");
  });

  test("rejects invalid query parameters with the error envelope", async () => {
    const response = await app.request("/api/search?perPage=999");
    expect(response.status).toBe(400);

    const body = (await response.json()) as {
      error: { code: string; message: string };
    };

    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  test("returns a JSON 404", async () => {
    const response = await app.request("/api/nope");
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = (await response.json()) as {
      error: { code: string };
    };

    expect(body.error.code).toBe("NOT_FOUND");
  });
});
