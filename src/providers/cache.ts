import { rootLogger } from "../lib/logger";
import { recordCacheRequest, recordCacheWrite } from "../lib/metrics";
import { redisStore } from "../lib/redis";

type CacheBucket = "mapping" | "episodes" | "stream" | "transient";

function positiveTtl(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const TTL: Record<CacheBucket, number> = {
  mapping: positiveTtl("CACHE_TTL_MAPPING", 604_800),
  episodes: positiveTtl("CACHE_TTL_EPISODES", 3_600),
  stream: positiveTtl("CACHE_TTL_STREAM", 300),
  transient: positiveTtl("CACHE_TTL_TRANSIENT", 90),
};

const PREFIX = "provider:";
let warned = false;

type ProviderStore = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
};

let store: ProviderStore | null = redisStore;

/** Test hook: replace Redis with a bounded in-test map. */
export function setProviderCacheStore(next: ProviderStore | null): void {
  store = next;
  warned = false;
}

function warn(operation: string, error: unknown): void {
  if (warned) return;
  warned = true;
  rootLogger.warn(
    {
      cacheLayer: "redis",
      operation,
      err: error,
    },
    "provider_cache_operation_failed",
  );
}

/**
 * Provider-level cache in Redis. Providers degrade to fetching upstream when
 * the cache is unavailable; the response cache in front of them is what
 * prevents an outage from turning into unbounded upstream work.
 */
export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!store) return null;
  try {
    const value = await store.get<T>(`${PREFIX}${key}`);
    recordCacheRequest("redis", value === undefined ? "miss" : "hit");
    return value ?? null;
  } catch (error) {
    recordCacheRequest("redis", "error");
    warn("read", error);
    return null;
  }
}

export async function cacheSet(
  key: string,
  value: unknown,
  bucket: CacheBucket = "mapping",
): Promise<void> {
  if (!store) return;
  try {
    await store.set(`${PREFIX}${key}`, value, TTL[bucket]);
    recordCacheWrite("redis", "success");
  } catch (error) {
    recordCacheWrite("redis", "error");
    warn("write", error);
  }
}
