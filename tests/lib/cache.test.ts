import { describe, expect, test } from "bun:test";
import { CacheUnavailableError } from "../../src/lib/errors";
import {
  cacheKey,
  ResponseCache,
  type CacheBackend,
} from "../../src/lib/cache";

function fakeBackend(initial: Record<string, unknown> = {}) {
  const values = new Map<string, unknown>(Object.entries(initial));
  const gets: string[] = [];
  const sets: Array<{ key: string; value: unknown; ttl?: number }> = [];

  const backend: CacheBackend = {
    get: async <T>(key: string): Promise<T | undefined> => {
      gets.push(key);
      return values.get(key) as T | undefined;
    },
    set: async (key, value, ttl) => {
      sets.push({ key, value, ttl });
      values.set(key, value);
      return true;
    },
  };

  return { backend, gets, sets, values };
}

describe("response cache", () => {
  test("stores the value in Redis and serves the next request from it", async () => {
    const { backend, gets, sets } = fakeBackend();
    let loads = 0;
    const cache = new ResponseCache({ enabled: true, backend });

    const first = await cache.getOrSet("detail:1", 60, async () => {
      loads += 1;
      return { id: 1 };
    });
    const second = await cache.getOrSet("detail:1", 60, async () => {
      loads += 1;
      return { id: 2 };
    });

    expect(first).toEqual({ id: 1 });
    expect(second).toEqual({ id: 1 });
    expect(loads).toBe(1);
    expect(gets).toEqual(["detail:1", "detail:1"]);
    expect(sets).toEqual([
      { key: "detail:1", value: { id: 1 }, ttl: 60 },
    ]);
  });

  test("reads a Redis hit and skips the loader", async () => {
    const { backend } = fakeBackend({
      "detail:1": { id: 1, cached: true },
    });
    let loads = 0;
    const cache = new ResponseCache({ enabled: true, backend });

    const result = await cache.getOrSet("detail:1", 60, async () => {
      loads += 1;
      return { id: 1, cached: false };
    });

    expect(result).toEqual({ id: 1, cached: true });
    expect(loads).toBe(0);
  });

  test("uses a TTL computed from the stored value", async () => {
    const { backend, sets } = fakeBackend();
    const cache = new ResponseCache({ enabled: true, backend });

    await cache.getOrSet(
      "episodes:1",
      (value: { partial: boolean }) => (value.partial ? 30 : 3_600),
      async () => ({ partial: true }),
    );
    await cache.getOrSet(
      "episodes:2",
      (value: { partial: boolean }) => (value.partial ? 30 : 3_600),
      async () => ({ partial: false }),
    );

    expect(sets.map((set) => set.ttl)).toEqual([30, 3_600]);
  });

  test("falls back to one second for an invalid TTL", async () => {
    const { backend, sets } = fakeBackend();
    const cache = new ResponseCache({ enabled: true, backend });

    await cache.getOrSet("home", () => 0, async () => ({ ok: true }));

    expect(sets[0].ttl).toBe(1);
  });

  test("deduplicates concurrent misses", async () => {
    const { backend } = fakeBackend();
    let loads = 0;
    const cache = new ResponseCache({ enabled: true, backend });

    const load = async () => {
      loads += 1;
      await new Promise((resolve) => setTimeout(resolve, 1));
      return { ok: true };
    };

    const [left, right] = await Promise.all([
      cache.getOrSet("home", 60, load),
      cache.getOrSet("home", 60, load),
    ]);

    expect(left).toEqual({ ok: true });
    expect(right).toEqual({ ok: true });
    expect(loads).toBe(1);
  });

  test("fails closed with CacheUnavailableError when Redis reads fail", async () => {
    const backend: CacheBackend = {
      get: async () => {
        throw new Error("redis down");
      },
      set: async () => true,
    };
    const cache = new ResponseCache({ enabled: true, backend });

    await expect(
      cache.getOrSet("detail:1", 60, async () => ({ id: 1 })),
    ).rejects.toBeInstanceOf(CacheUnavailableError);

    // The breaker must not call Redis (or the loader) again immediately.
    await expect(
      cache.getOrSet("detail:2", 60, async () => ({ id: 2 })),
    ).rejects.toBeInstanceOf(CacheUnavailableError);
  });

  test("caps distinct in-flight keys", async () => {
    const { backend } = fakeBackend();
    const cache = new ResponseCache({
      enabled: true,
      backend,
      maxInflightKeys: 1,
    });

    const slow = new Promise<{ id: number }>(() => undefined);
    const first = cache.getOrSet("a", 60, () => slow);
    await Bun.sleep(0);
    await expect(
      cache.getOrSet("b", 60, async () => ({ id: 2 })),
    ).rejects.toThrow("distinct cache keys");

    void first.catch(() => undefined);
  });

  test("does nothing when caching is disabled", async () => {
    const { backend, gets, sets } = fakeBackend();
    let loads = 0;
    const cache = new ResponseCache({ enabled: false, backend });

    await cache.getOrSet("home", 60, async () => {
      loads += 1;
      return { ok: true };
    });
    await cache.getOrSet("home", 60, async () => {
      loads += 1;
      return { ok: true };
    });

    expect(loads).toBe(2);
    expect(gets).toHaveLength(0);
    expect(sets).toHaveLength(0);
  });
});

describe("cacheKey", () => {
  test("sorts and encodes parameters for stable keys", () => {
    expect(
      cacheKey("streams:1", {
        provider: "all",
        baseUrl: "https://api.example/",
        type: "sub",
      }),
    ).toBe(
      "streams:1?baseUrl=https%3A%2F%2Fapi.example%2F&provider=all&type=sub",
    );
  });

  test("omits undefined and null values", () => {
    expect(cacheKey("search", { q: undefined, page: 1, year: null })).toBe(
      "search?page=1",
    );
  });
});
