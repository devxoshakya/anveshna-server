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
  return {
    get: <T>(key: string) =>
      (getResult ? getResult() : Promise.resolve(undefined)) as Promise<T | undefined>,
    set: async () => true,
  };
}

describe("response cache metrics", () => {
  test("records L1 misses, L2 misses, L2 writes and L1 hits", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(),
      now: () => 1,
    });

    const l1MissBefore = await metricValue("anveshna_cache_requests_total", {
      layer: "l1",
      result: "miss",
    });
    const l2MissBefore = await metricValue("anveshna_cache_requests_total", {
      layer: "l2",
      result: "miss",
    });
    const writeBefore = await metricValue("anveshna_cache_writes_total", {
      layer: "l2",
      result: "success",
    });
    const hitBefore = await metricValue("anveshna_cache_requests_total", {
      layer: "l1",
      result: "hit",
    });

    await cache.getOrSet("metrics:miss", 60, async () => ({ value: 1 }));
    await Bun.sleep(5);
    await cache.getOrSet("metrics:miss", 60, async () => ({ value: 2 }));

    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "l1",
        result: "miss",
      }),
    ).toBe(l1MissBefore + 1);
    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "l2",
        result: "miss",
      }),
    ).toBe(l2MissBefore + 1);
    expect(
      await metricValue("anveshna_cache_writes_total", {
        layer: "l2",
        result: "success",
      }),
    ).toBe(writeBefore + 1);
    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "l1",
        result: "hit",
      }),
    ).toBe(hitBefore + 1);
    expect(await metricValue("anveshna_cache_l1_entries")).toBeGreaterThan(0);
  });

  test("records a KV read hit", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(async () => ({ cached: true })),
    });

    const before = await metricValue("anveshna_cache_requests_total", {
      layer: "l2",
      result: "hit",
    });

    const value = await cache.getOrSet("metrics:kv-hit", 60, async () => ({
      cached: false,
    }));
    expect(value).toEqual({ cached: true });

    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "l2",
        result: "hit",
      }),
    ).toBe(before + 1);
  });

  test("records a failed KV read and still falls back to the loader", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(async () => {
        throw new Error("kv down");
      }),
    });

    const before = await metricValue("anveshna_cache_requests_total", {
      layer: "l2",
      result: "error",
    });

    expect(
      await cache.getOrSet("metrics:kv-error", 60, async () => "loaded"),
    ).toBe("loaded");

    expect(
      await metricValue("anveshna_cache_requests_total", {
        layer: "l2",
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

  test("counts L1 entries evicted under size pressure", async () => {
    const cache = new ResponseCache({
      enabled: true,
      backend: fakeBackend(),
      maxEntries: 1,
      l1TtlSeconds: 60,
    });

    const before = await metricValue("anveshna_cache_evictions_total", {
      layer: "l1",
    });

    await cache.getOrSet("metrics:one", 60, async () => 1);
    await cache.getOrSet("metrics:two", 60, async () => 2);

    expect(
      await metricValue("anveshna_cache_evictions_total", { layer: "l1" }),
    ).toBeGreaterThan(before);
  });
});
