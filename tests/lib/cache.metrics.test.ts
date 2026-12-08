import { describe, expect, test } from "bun:test";
import { ResponseCache, type CacheBackend } from "../../src/lib/cache";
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

function fakeBackend(getResult?: () => Promise<unknown>): CacheBackend {
  const values = new Map<string, unknown>();
  return {
    get: <T>(key: string) =>
      (getResult
        ? getResult()
        : Promise.resolve(values.get(key))) as Promise<T | undefined>,
    set: async (key, value) => {
      values.set(key, value);
      return true;
    },
  };
}

describe("response cache metrics", () => {
  test("records Redis misses, writes and hits", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(),
      now: () => 1,
    });

    const missBefore = await metricValue("anveshna_cache_requests_total", {
      layer: "redis",
      result: "miss",
    });
    const writeBefore = await metricValue("anveshna_cache_writes_total", {
      layer: "redis",
      result: "success",
    });

    await cache.getOrSet("metrics:miss", 60, async () => ({ value: 1 }));
    await Bun.sleep(5);
    await cache.getOrSet("metrics:miss", 60, async () => ({ value: 2 }));

    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "redis",
        result: "miss",
      }),
    ).toBe(missBefore + 1);
    expect(
      await metricValue("anveshna_cache_writes_total", {
        layer: "redis",
        result: "success",
      }),
    ).toBe(writeBefore + 1);
  });

  test("records a Redis read hit", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(async () => ({ cached: true })),
    });

    const before = await metricValue("anveshna_cache_requests_total", {
      layer: "redis",
      result: "hit",
    });

    const value = await cache.getOrSet("metrics:redis-hit", 60, async () => ({
      cached: false,
    }));
    expect(value).toEqual({ cached: true });

    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "redis",
        result: "hit",
      }),
    ).toBe(before + 1);
  });

  test("records a failed Redis read", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(async () => {
        throw new Error("redis down");
      }),
    });

    const before = await metricValue("anveshna_cache_requests_total", {
      layer: "redis",
      result: "error",
    });

    await expect(
      cache.getOrSet("metrics:redis-error", 60, async () => "loaded"),
    ).rejects.toThrow();

    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "redis",
        result: "error",
      }),
    ).toBe(before + 1);
  });

  test("counts concurrent misses that share one loader", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(),
    });

    const before = await metricValue(
      "anveshna_cache_inflight_dedupes_total",
    );

    await Promise.all([
      cache.getOrSet("metrics:dedupe", 60, async () => ({ value: 1 })),
      cache.getOrSet("metrics:dedupe", 60, async () => ({ value: 2 })),
    ]);

    expect(
      await metricValue("anveshna_cache_inflight_dedupes_total"),
    ).toBe(before + 1);
  });
});
