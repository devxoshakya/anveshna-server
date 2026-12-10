import {
  recordCacheInflightDedupe,
  recordCacheRequest,
  recordCacheWrite,
} from "./metrics";
import { CacheUnavailableError, OverloadError } from "./errors";
import { currentLogger, markCacheStatus } from "./logger";
import { redisStore } from "./redis";

function envTtl(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Starting TTLs. Completed episode lists are chosen in the episodes service
 * from the media status; everything else is one value per response type.
 */
export const CACHE_TTL = {
  topAiring: envTtl("CACHE_TTL_TOP_AIRING", 21_600),
  upcoming: envTtl("CACHE_TTL_UPCOMING", 259_200),
  trendingCompact: envTtl("CACHE_TTL_TRENDING_COMPACT", 43_200),
  trendingExpanded: envTtl("CACHE_TTL_TRENDING_EXPANDED", 43_200),
  popular: envTtl("CACHE_TTL_POPULAR", 604_800),
  topRated: envTtl("CACHE_TTL_TOP_RATED", 604_800),
  search: envTtl("CACHE_TTL_SEARCH", 600),
  detail: envTtl("CACHE_TTL_DETAIL", 86_400),
  episodes: envTtl("CACHE_TTL_EPISODES", 3_600),
  episodesCompleted: envTtl("CACHE_TTL_EPISODES_COMPLETED", 2_592_000),
  streams: envTtl("CACHE_TTL_STREAM", 300),
  mapping: envTtl("CACHE_TTL_MAPPING", 604_800),
  transient: envTtl("CACHE_TTL_TRANSIENT", 90),
};

/** Slack before the next episode airs, so the episode list is refreshed with it. */
const AIRING_TTL_SLACK_SECONDS = 300;
/** Upper bound for an airing TTL: a long break between cours still gets refreshed. */
const AIRING_TTL_MAX_SECONDS = 604_800;

/**
 * TTL that expires when the next episode airs, so a cached episode list is
 * rebuilt for the new episode. Falls back when AniList reports no next airing
 * episode (finished, cancelled or unknown).
 */
export function airingTtl(
  next: { timeUntilAiring: number } | null | undefined,
  fallback: number,
): number {
  const remaining = next?.timeUntilAiring;
  if (remaining === undefined || !Number.isFinite(remaining) || remaining <= 0) {
    return fallback;
  }

  return Math.min(
    Math.max(remaining - AIRING_TTL_SLACK_SECONDS, 60),
    AIRING_TTL_MAX_SECONDS,
  );
}

/**
 * Cached payloads keep the countdown from the moment they were loaded, so a
 * response served an hour later would report an hour too much. Recompute it
 * from the absolute air time, which never goes stale.
 */
export function freshAiring<T extends { airingAt: number; timeUntilAiring: number }>(
  next: T | null,
  now: number = Date.now(),
): T | null {
  if (!next) return null;
  const remaining = Math.max(next.airingAt - Math.floor(now / 1_000), 0);
  return remaining === next.timeUntilAiring
    ? next
    : { ...next, timeUntilAiring: remaining };
}

export type CacheBackend = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<unknown>;
};

type ResponseCacheOptions = {
  enabled?: boolean;
  backend?: CacheBackend | null;
  now?: () => number;
  maxInflightKeys?: number;
  maxInflightWaiters?: number;
  /** How long to fail fast after a Redis error, instead of retrying per key. */
  breakerMs?: number;
};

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
 * Redis-backed response cache with same-key deduplication.
 *
 * There is no in-process data cache: stale process memory was one of the
 * incident's growth paths. The only local state is a bounded map of in-flight
 * loaders and a short circuit breaker. Redis failures never fall through to the
 * loader: they return a controlled 503 (or a cached value when the read itself
 * succeeded). The breaker makes every request after a failure fail fast for a
 * few seconds, so an outage cannot become an upstream request storm.
 */
export class ResponseCache {
  private readonly enabled: boolean;
  private readonly backend: CacheBackend | null;
  private readonly now: () => number;
  private readonly maxInflightKeys: number;
  private readonly maxInflightWaiters: number;
  private readonly breakerMs: number;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly warned = new Set<string>();
  private inflightWaiters = 0;
  private breakerUntil = 0;

  constructor(options: ResponseCacheOptions = {}) {
    this.enabled =
      options.enabled ??
      (process.env.NODE_ENV !== "test" && process.env.CACHE_DISABLED !== "1");
    this.backend =
      options.backend === undefined ? redisStore : options.backend;
    this.now = options.now ?? Date.now;
    this.maxInflightKeys = options.maxInflightKeys ?? 200;
    this.maxInflightWaiters = options.maxInflightWaiters ?? 500;
    this.breakerMs = options.breakerMs ?? 5_000;
  }

  get isEnabled(): boolean {
    return this.enabled && this.backend !== null;
  }

  /**
   * `ttlSeconds` may be a function so a loader can report that its value is
   * only partially complete and have it cached briefly instead of for the
   * full TTL.
   */
  async getOrSet<T>(
    key: string,
    ttlSeconds: number | ((value: T) => number),
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.isEnabled || !this.backend) {
      markCacheStatus("bypass");
      return loader();
    }

    if (this.now() < this.breakerUntil) {
      markCacheStatus("error");
      throw new CacheUnavailableError();
    }

    const pending = this.inflight.get(key);
    if (pending) {
      if (this.inflightWaiters >= this.maxInflightWaiters) {
        throw new OverloadError("Too many waiters for a cached key");
      }
      this.inflightWaiters += 1;
      recordCacheInflightDedupe();
      try {
        return (await pending) as T;
      } finally {
        this.inflightWaiters -= 1;
      }
    }

    if (this.inflight.size >= this.maxInflightKeys) {
      throw new OverloadError("Too many distinct cache keys in flight");
    }

    const promise = this.load(key, ttlSeconds, loader);
    this.inflight.set(key, promise);

    try {
      return await promise;
    } finally {
      this.inflight.delete(key);
    }
  }

  clear(): void {
    this.inflight.clear();
    this.inflightWaiters = 0;
    this.warned.clear();
    this.breakerUntil = 0;
  }

  private async load<T>(
    key: string,
    ttl: number | ((value: T) => number),
    loader: () => Promise<T>,
  ): Promise<T> {
    let remote: T | undefined;
    try {
      remote = await this.backend!.get<T>(key);
    } catch (error) {
      this.fail("read", error);
      recordCacheRequest("redis", "error");
      markCacheStatus("error");
      throw new CacheUnavailableError();
    }

    if (remote !== undefined) {
      recordCacheRequest("redis", "hit");
      markCacheStatus("hit");
      return remote;
    }

    recordCacheRequest("redis", "miss");
    markCacheStatus("miss");

    const value = await loader();
    const ttlSeconds = resolveTtl(ttl, value);

    try {
      await this.backend!.set(key, value, ttlSeconds);
      recordCacheWrite("redis", "success");
    } catch (error) {
      this.fail("write", error);
      recordCacheWrite("redis", "error");
      // The value is still valid for this caller. The breaker stops the next
      // requests from repeating the upstream load.
      this.breakerUntil = this.now() + this.breakerMs;
    }

    return value;
  }

  private fail(operation: "read" | "write", error: unknown): void {
    this.breakerUntil = this.now() + this.breakerMs;
    if (this.warned.has(operation)) return;
    this.warned.add(operation);
    currentLogger().warn(
      { cacheLayer: "redis", operation, err: error },
      "redis_cache_operation_failed",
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
