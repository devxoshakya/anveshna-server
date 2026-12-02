import type { SdkCache } from 'anime-sdk';

// Public-data-only, per-process TTL/LRU cache. Replace with existing Redis if available.
export function createPublicCache(maxEntries = 500): SdkCache {
  if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new Error('Invalid cache size');
  const entries = new Map<string, { value: unknown; expires: number }>();
  const ttl = (key: string) => key.startsWith('mapping:') ? 86_400_000
    : key.startsWith('app:info:') ? 3_600_000
    : key.startsWith('app:search:') || key.startsWith('search:') ? 300_000
    : key.startsWith('content:') ? 300_000 : 0;
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires <= Date.now()) { entries.delete(key); return undefined; }
      entries.delete(key); entries.set(key, entry);
      return entry.value;
    },
    set(key, value) {
      const duration = ttl(key);
      if (!duration || value == null) return; // no signed URLs, unknown keys or negative mappings
      entries.delete(key);
      entries.set(key, { value, expires: Date.now() + duration });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next();
        if (oldest.done) break;
        entries.delete(oldest.value);
      }
    },
  };
}
