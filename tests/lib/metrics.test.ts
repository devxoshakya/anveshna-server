import { describe, expect, test } from "bun:test";
import {
  instrumentAxiosClient,
  providerOperation,
  recordProviderRetry,
  registry,
  trackProviderCall,
} from "../../src/lib/metrics";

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

describe("provider metrics", () => {
  test("records success, failure, timeout and rate-limit outcomes", async () => {
    const before = await metricValue("anveshna_provider_requests_total", {
      provider: "tmdb",
      operation: "episode",
      outcome: "success",
    });

    await trackProviderCall("tmdb", "episode", async () => ({ ok: true }));

    expect(
      await metricValue("anveshna_provider_requests_total", {
        provider: "tmdb",
        operation: "episode",
        outcome: "success",
      }),
    ).toBe(before + 1);

    const timeoutBefore = await metricValue(
      "anveshna_upstream_timeouts_total",
      { component: "anilist" },
    );

    const abort = new Error("aborted");
    abort.name = "AbortError";
    await expect(
      trackProviderCall("anilist", "media_page", async () => {
        throw abort;
      }),
    ).rejects.toThrow("aborted");

    expect(
      await metricValue("anveshna_provider_requests_total", {
        provider: "anilist",
        operation: "media_page",
        outcome: "timeout",
      }),
    ).toBeGreaterThan(0);
    expect(
      await metricValue("anveshna_upstream_timeouts_total", {
        component: "anilist",
      }),
    ).toBe(timeoutBefore + 1);

    const rateLimited = Object.assign(new Error("slow down"), {
      response: { status: 429 },
    });
    await expect(
      trackProviderCall("tmdb", "search", async () => {
        throw rateLimited;
      }),
    ).rejects.toThrow("slow down");

    expect(
      await metricValue("anveshna_provider_requests_total", {
        provider: "tmdb",
        operation: "search",
        outcome: "rate_limited",
      }),
    ).toBeGreaterThan(0);
  });

  test("in-flight gauge returns to zero after every call", async () => {
    await Promise.all([
      trackProviderCall("mal", "metadata", async () => 1),
      trackProviderCall("mal", "metadata", async () => 2),
    ]);

    expect(
      await metricValue("anveshna_provider_requests_in_flight", {
        provider: "mal",
      }),
    ).toBe(0);
  });

  test("retries are counted by reason without a URL label", async () => {
    recordProviderRetry("tmdb", "rate_limited");
    expect(
      await metricValue("anveshna_provider_retries_total", {
        provider: "tmdb",
        reason: "rate_limited",
      }),
    ).toBeGreaterThan(0);
  });
});

describe("axios instrumentation", () => {
  // Structural fake instead of the real axios module: another test file mocks
  // "axios" globally, and Bun's module mock leaks across the full suite.
  function fakeClient(status = 200) {
    type Handler = (value: any) => any;
    const requestHandlers: Handler[] = [];
    const responseHandlers: Handler[] = [];
    const errorHandlers: Handler[] = [];

    const client = {
      interceptors: {
        request: { use: (fn: Handler) => requestHandlers.push(fn) },
        response: {
          use: (ok: Handler, fail: Handler) => {
            responseHandlers.push(ok);
            errorHandlers.push(fail);
          },
        },
      },
      async get(url: string) {
        let config: any = { baseURL: "https://myanimelist.net", url };
        for (const handler of requestHandlers) {
          config = (await handler(config)) ?? config;
        }

        if (status !== 200) {
          const error = Object.assign(new Error("rate limited"), {
            config,
            response: { status },
          });
          for (const handler of errorHandlers) handler(error);
          throw error;
        }

        let response: any = {
          data: "ok",
          status,
          statusText: "OK",
          headers: {},
          config,
        };
        for (const handler of responseHandlers) {
          response = handler(response) ?? response;
        }
        return response;
      },
    };

    instrumentAxiosClient(client as any, "mal");
    return client;
  }

  test("counts the request and returns the axios response untouched", async () => {
    const client = fakeClient();
    const before = await metricValue("anveshna_provider_requests_total", {
      provider: "mal",
      operation: "metadata",
      outcome: "success",
    });

    const response = await client.get("/anime/154587");
    expect(response.data).toBe("ok");

    expect(
      await metricValue("anveshna_provider_requests_total", {
        provider: "mal",
        operation: "metadata",
        outcome: "success",
      }),
    ).toBe(before + 1);
    expect(
      await metricValue("anveshna_provider_requests_in_flight", {
        provider: "mal",
      }),
    ).toBe(0);
  });

  test("classifies a 429 as rate_limited", async () => {
    const client = fakeClient(429);
    await expect(client.get("/anime/1/_/pics")).rejects.toThrow("rate limited");

    expect(
      await metricValue("anveshna_provider_requests_total", {
        provider: "mal",
        operation: "pictures",
        outcome: "rate_limited",
      }),
    ).toBeGreaterThan(0);
  });
});

describe("label cardinality", () => {
  test("provider operations stay in a fixed set for arbitrary ids and URLs", () => {
    const allowed = new Set([
      "metadata",
      "pictures",
      "episodes",
      "request",
      "search",
      "watch",
      "ajax",
      "player",
      "season",
      "episode",
      "show",
      "skip_times",
    ]);

    const urls = [
      "/anime/1",
      "/anime/999999",
      "/filter?keyword=naruto",
      "/watch/one-piece-123",
      "/ajax/server/list?x=1",
      "/tv/123/season/4/episode/9",
      "/stream/mal/123/1/sub",
    ];

    for (const provider of ["mal", "anikoto", "tmdb", "megaplay"] as const) {
      for (const url of urls) {
        const operation = providerOperation(provider, url);
        expect(allowed.has(operation)).toBe(true);
        expect(operation).not.toContain("999999");
        expect(operation).not.toContain("?");
      }
    }
  });
});
