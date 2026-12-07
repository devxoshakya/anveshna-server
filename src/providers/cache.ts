import {
  recordCacheEviction,
  recordCacheRequest,
  recordCacheWrite,
} from "../lib/metrics";

type CacheBucket = "mapping" | "episodes" | "stream";

type CacheEntry = {
  value: unknown;
  expiresAt: number;
};

const TTL: Record<CacheBucket, number> = {
  mapping: Number(process.env.CACHE_TTL_MAPPING ?? 86_400),
  episodes: Number(process.env.CACHE_TTL_EPISODES ?? 3_600),
  stream: Number(process.env.CACHE_TTL_STREAM ?? 300),
};

const cache = new Map<string, CacheEntry>();

function purgeExpired(): number {
  const now = Date.now();
  let removed = 0;
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function cacheGet<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) {
    recordCacheRequest("provider_memory", "miss");
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    recordCacheRequest("provider_memory", "miss");
    recordCacheEviction("provider_memory");
    return null;
  }
  recordCacheRequest("provider_memory", "hit");
  return entry.value as T;
}

export function cacheSet(
  key: string,
  value: unknown,
  bucket: CacheBucket = "mapping",
): void {
  // Keep the in-memory store bounded. The scrapers use short-lived keys
  // (title searches, episode lists, resolved streams), so a modest ceiling is
  // enough for a single long-running Node process.
  if (cache.size > 2_000) {
    recordCacheEviction("provider_memory", purgeExpired());
  }
  cache.set(key, {
    value,
    expiresAt: Date.now() + TTL[bucket] * 1_000,
  });
  recordCacheWrite("provider_memory", "success");
}

export function cacheDel(key: string): void {
  cache.delete(key);
}

export function cacheStats(): { size: number; keys: string[] } {
  return { size: cache.size, keys: [...cache.keys()] };
}
