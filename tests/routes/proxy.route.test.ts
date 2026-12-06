import { afterEach, describe, expect, test } from "bun:test";
import app from "../../src/index";
import { registry } from "../../src/lib/metrics";

async function metricValue(
  name: string,
  labels: Record<string, string> = {},
): Promise<number> {
  const metric = (await registry.getMetricsAsJSON()).find(
    (entry) => entry.name === name,
  ) as { values?: Array<{ labels: Record<string, string>; value: number }> } | undefined;

  const row = metric?.values?.find((value) =>
    Object.entries(labels).every(
      ([key, expected]) => value.labels?.[key] === expected,
    ),
  );
  return row?.value ?? 0;
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("HLS proxy", () => {
  test("fetches, rewrites and serves a playlist", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://cdn.example/master.m3u8");
      expect((init?.headers as Record<string, string>).Referer).toBe(
        "https://ref.example/",
      );
      return new Response(
        [
          "#EXTM3U",
          "#EXT-X-STREAM-INF:BANDWIDTH=1000",
          "720p/index.m3u8",
        ].join("\n"),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const response = await app.request(
      "https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fmaster.m3u8&ref=https%3A%2F%2Fref.example%2F",
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain(
      "application/vnd.apple.mpegurl",
    );
    const text = await response.text();
    expect(text).toContain(
      "https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2F720p%2Findex.m3u8&ref=https%3A%2F%2Fref.example%2F",
    );
  });

  test("returns 502 when the upstream playlist fails", async () => {
    globalThis.fetch = (async () =>
      new Response("nope", { status: 500 })) as unknown as typeof fetch;

    const response = await app.request(
      "https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fmaster.m3u8",
    );

    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UPSTREAM_ERROR");
  });

  test("rejects a missing or invalid URL", async () => {
    const response = await app.request("https://api.example/api/proxy/hls");
    expect(response.status).toBe(400);
  });
});

describe("subtitle proxy", () => {
  test("converts SRT to WEBVTT", async () => {
    globalThis.fetch = (async () =>
      new Response("1\n00:00:01,000 --> 00:00:03,000\nHello", {
        status: 200,
      })) as unknown as typeof fetch;

    const response = await app.request(
      "https://api.example/api/proxy/subtitle?url=https%3A%2F%2Fcdn.example%2Fen.srt",
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/vtt");
    expect(await response.text()).toBe(
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nHello",
    );
  });
});

describe("segment proxy", () => {
  test("passes binary segments through without playlist rewriting", async () => {
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Referer).toBe(
        "https://ref.example/",
      );
      return new Response(new Uint8Array([0x47, 0x40, 0x11]), {
        status: 200,
        headers: { "content-type": "video/mp2t" },
      });
    }) as unknown as typeof fetch;

    const response = await app.request(
      "https://api.example/api/proxy/segment?url=https%3A%2F%2Fcdn.example%2F1.ts&ref=https%3A%2F%2Fref.example%2F",
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp2t");
    expect(response.headers.get("cache-control")).toContain("max-age=300");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([0x47, 0x40, 0x11]),
    );

    // Bytes are counted while streaming, not by buffering the response.
    expect(
      await metricValue("anveshna_proxy_bytes_total", { route: "segment" }),
    ).toBeGreaterThanOrEqual(3);
    expect(
      await metricValue("anveshna_proxy_active_streams", { route: "segment" }),
    ).toBe(0);
  });
});

describe("video proxy", () => {
  test("passes through range status and headers", async () => {
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Range).toBe("bytes=0-2");
      expect(headers.Referer).toBe("https://ref.example/");
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 206,
        headers: {
          "content-type": "video/mp4",
          "content-range": "bytes 0-2/3",
          "accept-ranges": "bytes",
        },
      });
    }) as unknown as typeof fetch;

    const response = await app.request(
      "https://api.example/api/proxy/video?url=https%3A%2F%2Fcdn.example%2Fa.mp4&ref=https%3A%2F%2Fref.example%2F",
      { headers: { Range: "bytes=0-2" } },
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("content-range")).toBe("bytes 0-2/3");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
  });
});
