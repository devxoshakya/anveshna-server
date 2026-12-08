import { RedisClient } from "bun";
import {
  observeCacheOperation,
  recordRedisError,
  recordRedisSuccess,
} from "./metrics";
import { rootLogger } from "./logger";

export type RedisStore = {
  readonly enabled: true;
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  close(): void;
};

export type RedisStoreOptions = {
  url?: string;
  enabled?: boolean;
  commandTimeoutMs?: number;
  maxPayloadBytes?: number;
};

const KEY_PREFIX = "anveshna:v2";

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Downward-only jitter never extends a TTL past the caller's deadline. */
function jitteredTtl(ttlSeconds: number): number {
  const factor = 0.9 + Math.random() * 0.1;
  return Math.max(1, Math.round(ttlSeconds * factor));
}

/**
 * One long-lived Redis client per process. Bun's native client connects
 * lazily; we also call `connect()` so a cold start reports the failure once
 * instead of on every command. Offline queueing is disabled so a Redis outage
 * fails fast instead of buffering commands in memory.
 *
 * There is no per-command timeout in Bun's client, so every call is raced
 * against REDIS_COMMAND_TIMEOUT_MS. A command that loses the race is still
 * sent, but the caller stops waiting and the circuit opens via the failure.
 */
export function createRedisStore(
  options: RedisStoreOptions = {},
): RedisStore | null {
  const enabled =
    options.enabled ??
    (process.env.NODE_ENV !== "test" && process.env.CACHE_DISABLED !== "1");
  const url = (options.url ?? process.env.REDIS_URL ?? "").trim();
  if (!enabled || !url) return null;

  const commandTimeoutMs =
    options.commandTimeoutMs ?? envInt("REDIS_COMMAND_TIMEOUT_MS", 1_000);
  const maxPayloadBytes =
    options.maxPayloadBytes ?? envInt("CACHE_MAX_PAYLOAD_BYTES", 1_048_576);

  const client = new RedisClient(url, {
    connectionTimeout: envInt("REDIS_CONNECT_TIMEOUT_MS", 1_000),
    autoReconnect: true,
    maxRetries: envInt("REDIS_MAX_RETRIES", 5),
    enableOfflineQueue: false,
    enableAutoPipelining: false,
  });

  let closed = false;

  client.onclose = (error) => {
    if (closed) return;
    recordRedisError("connect");
    rootLogger.warn(
      { err: error, cacheLayer: "redis" },
      "redis_connection_closed",
    );
  };

  let connecting: Promise<void> | null = null;

  async function ensureConnected(): Promise<void> {
    if (client.connected) return;
    if (!connecting) {
      connecting = withTimeout(
        client.connect(),
        commandTimeoutMs,
        "redis connect",
      ).finally(() => {
        connecting = null;
      });
    }
    await connecting;
    recordRedisSuccess();
  }

  async function command<T>(
    operation: "get" | "set",
    fn: () => Promise<T>,
  ): Promise<T> {
    const started = performance.now();
    const cacheOperation = operation === "get" ? "read" : "write";
    try {
      await ensureConnected();
      const result = await withTimeout(
        fn(),
        commandTimeoutMs,
        `redis ${operation}`,
      );
      recordRedisSuccess();
      observeCacheOperation(
        "redis",
        cacheOperation,
        (performance.now() - started) / 1_000,
      );
      return result;
    } catch (error) {
      recordRedisError(operation);
      observeCacheOperation(
        "redis",
        cacheOperation,
        (performance.now() - started) / 1_000,
      );
      throw error;
    }
  }

  return {
    enabled: true,
    async get<T>(key: string): Promise<T | undefined> {
      const raw = await command("get", () => client.get(`${KEY_PREFIX}:${key}`));
      if (raw === null) return undefined;
      try {
        return JSON.parse(raw) as T;
      } catch {
        // A truncated or hand-edited entry must not fail the request; treat it
        // as a miss and let the next write replace it.
        rootLogger.warn({ cacheLayer: "redis" }, "redis_cache_corrupt_entry");
        return undefined;
      }
    },
    async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
      const payload = JSON.stringify(value);
      const bytes = Buffer.byteLength(payload);
      // Oversized payloads are skipped rather than silently eating Redis
      // memory. The upstream response is still returned to the caller.
      if (bytes > maxPayloadBytes) {
        rootLogger.warn(
          { cacheLayer: "redis", bytes, max: maxPayloadBytes },
          "redis_payload_skipped",
        );
        return;
      }
      await command("set", () =>
        client.set(`${KEY_PREFIX}:${key}`, payload, "EX", jitteredTtl(ttlSeconds)),
      );
    },
    close(): void {
      closed = true;
      client.close();
    },
  };
}

export const redisStore = createRedisStore();
