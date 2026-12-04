import { kv as defaultKv } from "./kv";

function envTtl(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const CACHE_TTL = {
  home: envTtl("CACHE_TTL_HOME", 300),
  trending: envTtl("CACHE_TTL_TRENDING", 600),
  search: envTtl("CACHE_TTL_SEARCH", 60),
  detail: envTtl("CACHE_TTL_DETAIL", 21_600),
  episodes: envTtl("CACHE_TTL_EPISODES", 3_600),
  streams: envTtl("CACHE_TTL_STREAM", 300),
  mapping: envTtl("CACHE_TTL_MAPPING", 86_400),
};

const KEY_PREFIX = "anveshna:v1";

export type CacheBackend = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown, ttl?: number): Promise<unknown>;
};

type CacheEntry = {
  value: unknown;
  expiresAt: number;
};

type ResponseCacheOptions = {
  enabled?: boolean;
  backend?: CacheBackend | null;
  l1TtlSeconds?: number;
  maxEntries?: number;
  now?: () => number;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function cacheKey(
  prefix: string,
  params: Record<string, unknown> = {},
): string {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => {
      const serialized = Array.isArray(value) ? value.join(",") : String(value);
      return `${encodeURIComponent(key)}=${encodeURIComponent(serialized)}`;
    })
    .join("&");

  return query ? `${prefix}?${query}` : prefix;
}

/**
 * Two-level response cache:
 * - L1: a tiny in-process map (2 minutes by default) so hot requests never pay
 *   a KV round trip. A KV read measured 0.2-1.6s, so the L1 window is kept well
 *   above the upstream jitter to cover a popular id's repeat views.
 * - L2: Cloudflare KV, with the same TTL as the response. Keyv stores the
 *   value and enforces the expiry client-side, while KV also receives a native
 *   expiration so old entries are reclaimed.
 *
 * Concurrent misses for the same key share one loader promise. Cache failures
 * are logged once and never fail the API request.
 */
export class ResponseCache {
  private readonly enabled: boolean;
  private readonly backend: CacheBackend | null;
  private readonly l1TtlSeconds: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly memory = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly warned = new Set<string>();

  constructor(options: ResponseCacheOptions = {}) {
    this.enabled =
      options.enabled ??
      (process.env.NODE_ENV !== "test" && process.env.CACHE_DISABLED !== "1");
    this.backend =
      options.backend === undefined ? defaultKv : options.backend;
    this.l1TtlSeconds =
      options.l1TtlSeconds ?? envTtl("CACHE_TTL_L1", 120);
    this.maxEntries = options.maxEntries ?? 1_000;
    this.now = options.now ?? Date.now;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * `ttlSeconds` may be a function so a loader can report that its value is
   * only partially complete (for example episode metadata whose upstream
   * lookup failed) and have it cached briefly instead of for the full TTL.
   */
  async getOrSet<T>(
    key: string,
    ttlSeconds: number | ((value: T) => number),
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.enabled) return loader();

    const fullKey = `${KEY_PREFIX}:${key}`;
    const memoryHit = this.getMemory<T>(fullKey);
    if (memoryHit !== undefined) return memoryHit;

    const pending = this.inflight.get(fullKey);
    if (pending) return pending as Promise<T>;

    const promise = this.load(fullKey, ttlSeconds, loader);
    this.inflight.set(fullKey, promise);

    try {
      return await promise;
    } finally {
      this.inflight.delete(fullKey);
    }
  }

  clear(): void {
    this.memory.clear();
    this.inflight.clear();
    this.warned.clear();
  }

  private async load<T>(
    key: string,
    ttl: number | ((value: T) => number),
    loader: () => Promise<T>,
  ): Promise<T> {
    if (this.backend) {
      try {
        const remote = await this.backend.get<T>(key);
        if (remote !== undefined) {
          this.setMemory(key, remote, resolveTtl(ttl, remote));
          return remote;
        }
      } catch (error) {
        this.warn("read", error);
      }
    }

    const value = await loader();
    const ttlSeconds = resolveTtl(ttl, value);
    this.setMemory(key, value, ttlSeconds);

    if (this.backend) {
      // Do not make the first request wait for the KV write. The L1 entry is
      // already warm, and other instances will see the value on their next
      // miss. The write still reaches KV in this long-running Bun process.
      void this.backend
        .set(key, value, Math.round(ttlSeconds * 1_000))
        .catch((error: unknown) => this.warn("write", error));
    }

    return value;
  }

  private getMemory<T>(key: string): T | undefined {
    const entry = this.memory.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.memory.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  private setMemory(key: string, value: unknown, ttlSeconds: number): void {
    const ttl = Math.max(1, Math.min(ttlSeconds, this.l1TtlSeconds));

    if (this.memory.size >= this.maxEntries) {
      const now = this.now();
      for (const [entryKey, entry] of this.memory) {
        if (entry.expiresAt <= now) this.memory.delete(entryKey);
      }
      while (this.memory.size >= this.maxEntries) {
        const oldest = this.memory.keys().next().value;
        if (oldest === undefined) break;
        this.memory.delete(oldest);
      }
    }

    this.memory.set(key, {
      value,
      expiresAt: this.now() + ttl * 1_000,
    });
  }

  private warn(operation: string, error: unknown): void {
    if (this.warned.has(operation)) return;
    this.warned.add(operation);
    console.warn(
      `cloudflare_kv_${operation}_failed`,
      errorMessage(error),
    );
  }
}

function resolveTtl<T>(
  ttl: number | ((value: T) => number),
  value: T,
): number {
  const seconds = typeof ttl === "function" ? ttl(value) : ttl;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
}

export const responseCache = new ResponseCache();
