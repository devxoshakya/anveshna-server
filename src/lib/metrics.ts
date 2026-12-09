import type { AxiosInstance } from "axios";
import { currentLogger } from "./logger";
import { providerLimit } from "./limiter";
import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from "prom-client";

/**
 * One registry for every metric: the HTTP middleware from @hono/prometheus,
 * the application metrics below, and the Bun/Node runtime collectors. Labels
 * are deliberately bounded — never a URL, id, IP or request id.
 */
export const registry = new Registry();
registry.setDefaultLabels({ service: "anveshna-api" });

// Verified against Bun 1.4: prom-client's default collectors work, including
// event-loop lag and GC. Keep them; they are the runtime half of the contract.
collectDefaultMetrics({ register: registry });

export type ProviderName =
  | "anilist"
  | "anikoto"
  | "megaplay"
  | "mal"
  | "tmdb"
  | "aniskip";

export type ProxyRoute = "hls" | "subtitle" | "segment" | "video";

export type ProviderOutcome =
  | "success"
  | "error"
  | "timeout"
  | "rate_limited";

const providerRequests = new Counter({
  name: "anveshna_provider_requests_total",
  help: "Outbound provider requests by provider, operation and outcome.",
  labelNames: ["provider", "operation", "outcome"],
  registers: [registry],
});

const providerDuration = new Histogram({
  name: "anveshna_provider_request_duration_seconds",
  help: "Outbound provider request duration in seconds.",
  labelNames: ["provider", "operation"],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 7.5, 10, 15, 30],
  registers: [registry],
});

const providerInFlight = new Gauge({
  name: "anveshna_provider_requests_in_flight",
  help: "Provider requests currently in flight.",
  labelNames: ["provider"],
  registers: [registry],
});

const upstreamTimeouts = new Counter({
  name: "anveshna_upstream_timeouts_total",
  help: "Outbound calls that timed out, by component.",
  labelNames: ["component"],
  registers: [registry],
});

const providerRetries = new Counter({
  name: "anveshna_provider_retries_total",
  help: "Provider request retries by provider and reason.",
  labelNames: ["provider", "reason"],
  registers: [registry],
});

const providerFallbacks = new Counter({
  name: "anveshna_provider_fallback_total",
  help: "Fallbacks taken when a provider could not supply data.",
  labelNames: ["provider", "reason"],
  registers: [registry],
});

const streamResolutions = new Counter({
  name: "anveshna_stream_resolutions_total",
  help: "Stream resolutions by provider, audio type and outcome.",
  labelNames: ["provider", "type", "outcome"],
  registers: [registry],
});

const streamResolutionDuration = new Histogram({
  name: "anveshna_stream_resolution_duration_seconds",
  help: "Time to resolve one provider's streams for an episode.",
  labelNames: ["provider", "type"],
  buckets: [0.25, 0.5, 1, 2, 3, 5, 7.5, 10, 15, 30, 60],
  registers: [registry],
});

const cacheRequests = new Counter({
  name: "anveshna_cache_requests_total",
  help: "Cache lookups by layer and result.",
  labelNames: ["layer", "result"],
  registers: [registry],
});

const cacheWrites = new Counter({
  name: "anveshna_cache_writes_total",
  help: "Cache writes by layer and result.",
  labelNames: ["layer", "result"],
  registers: [registry],
});

const cacheOperationDuration = new Histogram({
  name: "anveshna_cache_operation_duration_seconds",
  help: "Cache operation latency in seconds.",
  labelNames: ["layer", "operation"],
  buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [registry],
});

const cacheDedupes = new Counter({
  name: "anveshna_cache_inflight_dedupes_total",
  help: "Concurrent cache misses that shared an in-flight loader.",
  registers: [registry],
});

const cacheRefreshes = new Counter({
  name: "anveshna_cache_refresh_total",
  help: "Cache loaders that refreshed a dataset after a miss.",
  labelNames: ["dataset"],
  registers: [registry],
});

const redisErrors = new Counter({
  name: "anveshna_redis_errors_total",
  help: "Redis command failures by operation.",
  labelNames: ["operation"],
  registers: [registry],
});

const redisUp = new Gauge({
  name: "anveshna_redis_up",
  help: "Whether the last Redis operation succeeded (1) or not (0).",
  registers: [registry],
});

const queueDepth = new Gauge({
  name: "anveshna_upstream_queue_depth",
  help: "Requests waiting for a bounded upstream slot.",
  labelNames: ["limiter"],
  registers: [registry],
});

const rateLimited = new Counter({
  name: "anveshna_rate_limited_total",
  help: "Requests rejected by a client rate limit, by scope.",
  labelNames: ["scope"],
  registers: [registry],
});

const overloads = new Counter({
  name: "anveshna_overload_total",
  help: "Work rejected because a bounded queue was full or waited too long.",
  labelNames: ["component"],
  registers: [registry],
});

const httpInFlight = new Gauge({
  name: "anveshna_http_requests_in_flight",
  help: "HTTP requests currently being processed.",
  registers: [registry],
});

const httpRequestSize = new Histogram({
  name: "anveshna_http_request_size_bytes",
  help: "HTTP request body size when a Content-Length is present.",
  labelNames: ["method", "route"],
  buckets: [256, 1_024, 4_096, 16_384, 65_536, 262_144, 1_048_576],
  registers: [registry],
});

const httpResponseSize = new Histogram({
  name: "anveshna_http_response_size_bytes",
  help: "HTTP response size when a Content-Length is measurable.",
  labelNames: ["method", "route"],
  buckets: [256, 1_024, 4_096, 16_384, 65_536, 262_144, 1_048_576, 4_194_304],
  registers: [registry],
});

const httpErrors = new Counter({
  name: "anveshna_http_errors_total",
  help: "HTTP error responses by route, status and error kind.",
  labelNames: ["method", "route", "status", "kind"],
  registers: [registry],
});

const proxyRequests = new Counter({
  name: "anveshna_proxy_requests_total",
  help: "Proxy requests by route and result.",
  labelNames: ["route", "result"],
  registers: [registry],
});

const proxyDuration = new Histogram({
  name: "anveshna_proxy_request_duration_seconds",
  help: "Time to fetch upstream headers and start a proxy response.",
  labelNames: ["route"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 15],
  registers: [registry],
});

const proxyFailures = new Counter({
  name: "anveshna_proxy_upstream_failures_total",
  help: "Proxy upstream failures by route and reason.",
  labelNames: ["route", "reason"],
  registers: [registry],
});

const proxyBytes = new Counter({
  name: "anveshna_proxy_bytes_total",
  help: "Bytes delivered to clients by the proxy, by route.",
  labelNames: ["route"],
  registers: [registry],
});

const proxyActiveStreams = new Gauge({
  name: "anveshna_proxy_active_streams",
  help: "Binary proxy responses currently streaming.",
  labelNames: ["route"],
  registers: [registry],
});

const proxyStreamDuration = new Histogram({
  name: "anveshna_proxy_stream_duration_seconds",
  help: "Wall-clock duration of a streamed proxy response body.",
  labelNames: ["route", "result"],
  buckets: [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 600, 1_800],
  registers: [registry],
});

const proxyCancellations = new Counter({
  name: "anveshna_proxy_client_cancellations_total",
  help: "Streamed proxy responses cancelled by the client.",
  labelNames: ["route"],
  registers: [registry],
});

new Gauge({
  name: "anveshna_process_memory_bytes",
  help: "Bun process memory by type.",
  labelNames: ["type"],
  registers: [registry],
  collect() {
    const usage = process.memoryUsage();
    this.set({ type: "rss" }, usage.rss);
    this.set({ type: "heap_used" }, usage.heapUsed);
    this.set({ type: "heap_total" }, usage.heapTotal);
    this.set({ type: "external" }, usage.external ?? 0);
  },
});

new Gauge({
  name: "anveshna_process_cpu_usage_seconds",
  help: "Cumulative Bun process CPU time by mode.",
  labelNames: ["mode"],
  registers: [registry],
  collect() {
    const usage = process.cpuUsage();
    this.set({ mode: "user" }, usage.user / 1_000_000);
    this.set({ mode: "system" }, usage.system / 1_000_000);
  },
});

new Gauge({
  name: "anveshna_process_uptime_seconds",
  help: "Seconds since the Bun process started.",
  registers: [registry],
  collect() {
    this.set(process.uptime());
  },
});

new Gauge({
  name: "anveshna_info",
  help: "Build information; always 1.",
  labelNames: ["version", "runtime"],
  registers: [registry],
}).set(
  { version: process.env.APP_VERSION ?? "2.0.0", runtime: `bun-${Bun.version}` },
  1,
);

/**
 * Low-cardinality operation name for a provider URL. Unrecognised paths fall
 * back to "request" so a new endpoint can never create a label per URL.
 */
export function providerOperation(
  provider: ProviderName,
  rawUrl: string,
): string {
  let path = rawUrl;
  try {
    path = new URL(rawUrl, "https://placeholder.invalid").pathname;
  } catch {
    // Keep the raw string; the checks below still work for relative paths.
  }
  path = path.toLowerCase();

  switch (provider) {
    case "mal":
      if (path.includes("/_/pics")) return "pictures";
      if (path.includes("/_/episode")) return "episodes";
      if (path.includes("/anime/")) return "metadata";
      return "request";
    case "anikoto":
      if (path.includes("/filter") || path.includes("/search")) return "search";
      if (path.includes("/watch/")) return "watch";
      if (path.includes("/ajax/")) return "ajax";
      return "request";
    case "megaplay":
      return path.includes("/stream/") ? "player" : "request";
    case "tmdb":
      if (path.includes("/search/")) return "search";
      if (path.includes("/season/") && path.includes("/episode/")) {
        return "episode";
      }
      if (path.includes("/season/")) return "season";
      if (path.includes("/tv/")) return "show";
      return "request";
    case "aniskip":
      return "skip_times";
    case "anilist":
      return "request";
  }
}

export function classifyProviderError(error: unknown): ProviderOutcome {
  const value = error as
    | {
        name?: string;
        code?: string;
        message?: string;
        response?: { status?: number };
      }
    | undefined;

  if (value?.response?.status === 429) return "rate_limited";
  if (
    value?.name === "AbortError" ||
    value?.name === "TimeoutError" ||
    value?.code === "ECONNABORTED" ||
    value?.code === "ETIMEDOUT" ||
    /timed?\s*out|timeout/i.test(value?.message ?? "")
  ) {
    return "timeout";
  }
  return "error";
}

function secondsSince(started: number): number {
  return (performance.now() - started) / 1_000;
}

export function observeProviderCall(
  provider: ProviderName,
  operation: string,
  outcome: ProviderOutcome,
  durationSeconds: number,
): void {
  providerRequests.inc({ provider, operation, outcome });
  providerDuration.observe({ provider, operation }, durationSeconds);
  if (outcome === "timeout") upstreamTimeouts.inc({ component: provider });

  // Debug-only: metadata, never URLs or payloads. Silent in production.
  currentLogger().debug(
    {
      provider,
      operation,
      outcome,
      durationMs: Math.round(durationSeconds * 1_000),
    },
    "provider_call",
  );
}

/**
 * Wrap one logical provider call with the global upstream budget, counts,
 * latency, in-flight and timeouts.
 */
export async function trackProviderCall<T>(
  provider: ProviderName,
  operation: string,
  fn: () => Promise<T>,
): Promise<T> {
  return providerLimit.run(async () => {
    const started = performance.now();
    providerInFlight.inc({ provider });
    try {
      const result = await fn();
      observeProviderCall(provider, operation, "success", secondsSince(started));
      return result;
    } catch (error) {
      observeProviderCall(
        provider,
        operation,
        classifyProviderError(error),
        secondsSince(started),
      );
      throw error;
    } finally {
      providerInFlight.dec({ provider });
    }
  });
}

export function recordProviderRetry(
  provider: ProviderName,
  reason: "rate_limited" | "server_error" | "network",
): void {
  providerRetries.inc({ provider, reason });
  currentLogger().debug({ provider, reason }, "provider_retry");
}

export function recordProviderFallback(
  provider: ProviderName,
  reason: string,
): void {
  providerFallbacks.inc({ provider, reason });
  currentLogger().debug({ provider, reason }, "provider_fallback");
}

type Tracking = {
  started: number;
  provider: ProviderName;
  operation: string;
  release: () => void;
};

const TRACKING_KEY = "__anveshnaTracking";

/**
 * Instrument an axios instance at the HTTP boundary. Used for MAL and Anikoto,
 * whose clients are the provider boundary. Operation names come from the URL
 * classifier, so label cardinality stays fixed.
 */
export function instrumentAxiosClient(
  client: AxiosInstance,
  provider: ProviderName,
): void {
  client.interceptors.request.use(async (config) => {
    const url = `${config.baseURL ?? ""}${config.url ?? ""}`;
    // AniList already runs inside trackProviderCall; acquiring twice here could
    // nest the same limiter. Other axios clients carry no outer slot.
    const release =
      provider === "anilist" ? () => undefined : await providerLimit.acquire();
    (config as unknown as Record<string, unknown>)[TRACKING_KEY] = {
      started: performance.now(),
      provider,
      operation: providerOperation(provider, url),
      release,
    } satisfies Tracking;
    providerInFlight.inc({ provider });
    return config;
  });

  client.interceptors.response.use(
    (response) => {
      finishAxiosTracking(response.config, "success");
      return response;
    },
    (error: unknown) => {
      const config = (error as { config?: object } | undefined)?.config;
      finishAxiosTracking(config, classifyProviderError(error));
      throw error;
    },
  );
}

function finishAxiosTracking(
  config: object | undefined,
  outcome: ProviderOutcome,
): void {
  if (!config) return;
  const record = config as Record<string, unknown>;
  const tracking = record[TRACKING_KEY] as Tracking | undefined;
  if (!tracking) return;
  delete record[TRACKING_KEY];

  tracking.release();
  providerInFlight.dec({ provider: tracking.provider });
  observeProviderCall(
    tracking.provider,
    tracking.operation,
    outcome,
    secondsSince(tracking.started),
  );
}

type ResolutionSummary = { sources: unknown[]; failures: unknown[] };

/**
 * Record one provider's stream resolution. `partial` means some servers
 * produced a source and others failed; `failure` means none did.
 */
export async function measureStreamResolution<T extends ResolutionSummary>(
  provider: "anikoto" | "megaplay",
  type: string,
  fn: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  try {
    const result = await fn();
    const outcome =
      result.sources.length === 0
        ? "failure"
        : result.failures.length > 0
          ? "partial"
          : "success";
    streamResolutions.inc({ provider, type, outcome });
    if (result.failures.length > 0) {
      recordProviderFallback(provider, "stream_server_failed");
    }
    if (outcome === "failure") {
      recordProviderFallback(provider, "stream_unresolved");
    }
    return result;
  } catch (error) {
    streamResolutions.inc({ provider, type, outcome: "error" });
    recordProviderFallback(provider, "stream_error");
    throw error;
  } finally {
    streamResolutionDuration.observe(
      { provider, type },
      secondsSince(started),
    );
  }
}

export function recordCacheRequest(
  layer: "redis",
  result: "hit" | "miss" | "error",
): void {
  cacheRequests.inc({ layer, result });
  currentLogger().debug({ cacheLayer: layer, result }, "cache_access");
}

export function recordCacheWrite(
  layer: "redis",
  result: "success" | "error",
): void {
  cacheWrites.inc({ layer, result });
  currentLogger().debug({ cacheLayer: layer, result }, "cache_write");
}

export function observeCacheOperation(
  layer: "redis",
  operation: "read" | "write",
  durationSeconds: number,
): void {
  cacheOperationDuration.observe({ layer, operation }, durationSeconds);
}

export function recordCacheInflightDedupe(): void {
  cacheDedupes.inc();
}

export type CacheDataset =
  | "home_top_airing"
  | "home_upcoming"
  | "trending_compact"
  | "trending_expanded"
  | "popular"
  | "top_rated"
  | "anime_detail";

export function recordCacheRefresh(dataset: CacheDataset): void {
  cacheRefreshes.inc({ dataset });
}

export function recordRedisError(operation: "connect" | "get" | "set"): void {
  redisErrors.inc({ operation });
  redisUp.set(0);
}

export function recordRedisSuccess(): void {
  redisUp.set(1);
}

export function setQueueDepth(limiter: string, depth: number): void {
  queueDepth.set({ limiter }, depth);
}

export function recordRateLimit(scope: string): void {
  rateLimited.inc({ scope });
}

export function recordOverload(component: string): void {
  overloads.inc({ component });
}

export function recordHttpError(
  method: string,
  route: string,
  status: number,
  kind: string,
): void {
  httpErrors.inc({ method, route, status: String(status), kind });
}

export function httpInFlightGauge(): Gauge {
  return httpInFlight;
}

export function observeHttpRequestSize(
  method: string,
  route: string,
  bytes: number,
): void {
  httpRequestSize.observe({ method, route }, bytes);
}

export function observeHttpResponseSize(
  method: string,
  route: string,
  bytes: number,
): void {
  httpResponseSize.observe({ method, route }, bytes);
}

export function recordProxyRequest(
  route: ProxyRoute,
  result: "success" | "error",
  durationSeconds: number,
): void {
  proxyRequests.inc({ route, result });
  proxyDuration.observe({ route }, durationSeconds);
}

export function recordProxyFailure(
  route: ProxyRoute,
  reason: "invalid_url" | "upstream_status" | "timeout" | "network",
): void {
  proxyFailures.inc({ route, reason });
  currentLogger().debug({ route, reason }, "proxy_upstream_failure");
}

export function recordProxyBytes(route: ProxyRoute, bytes: number): void {
  if (bytes > 0) proxyBytes.inc({ route }, bytes);
}

export function proxyFailureReason(
  error: unknown,
): "invalid_url" | "upstream_status" | "timeout" | "network" {
  const value = error as { name?: string; message?: string } | undefined;
  const message = value?.message ?? "";
  if (/private network|only http|invalid upstream url/i.test(message)) {
    return "invalid_url";
  }
  if (
    value?.name === "AbortError" ||
    value?.name === "TimeoutError" ||
    /timed?\s*out|timeout/i.test(message)
  ) {
    return "timeout";
  }
  if (/upstream responded with/i.test(message)) return "upstream_status";
  return "network";
}

/**
 * Wrap a streamed binary proxy body without buffering it. Bytes are counted as
 * they flow, duration ends when the client finishes or disconnects, and any
 * consumer backpressure is preserved because the underlying reader is pulled
 * lazily.
 */
export function instrumentStreamedResponse(
  route: ProxyRoute,
  response: Response,
  startedAt: number,
  onFinish?: () => void,
): Response {
  const body = response.body;
  if (!body) {
    onFinish?.();
    return response;
  }

  const reader = body.getReader();
  let bytes = 0;
  let finished = false;

  proxyActiveStreams.inc({ route });

  const finish = (result: "completed" | "cancelled" | "error") => {
    if (finished) return;
    finished = true;
    proxyActiveStreams.dec({ route });
    recordProxyBytes(route, bytes);
    proxyStreamDuration.observe({ route, result }, secondsSince(startedAt));
    if (result === "cancelled") proxyCancellations.inc({ route });
    onFinish?.();
  };

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          finish("completed");
          controller.close();
          return;
        }
        if (value) {
          bytes += value.byteLength;
          controller.enqueue(value);
        }
      } catch (error) {
        finish("error");
        controller.error(error);
      }
    },
    async cancel(reason) {
      finish("cancelled");
      await reader.cancel(reason).catch(() => undefined);
    },
  });

  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
