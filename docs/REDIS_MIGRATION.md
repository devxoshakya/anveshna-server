# Redis cache and overload-protection migration

Status: implemented on a branch; not yet deployed or load-tested.

## What changed

| Area | File(s) |
| --- | --- |
| Redis client + key prefix `anveshna:v2:` | `src/lib/redis.ts` (replaces `src/lib/kv.ts`) |
| Response cache: Redis only, dedupe, breaker, 503 | `src/lib/cache.ts` |
| Provider cache: Redis, async API, transient bucket | `src/providers/cache.ts` + call sites in `anikoto.ts`, `aniskip.ts`, `mal.ts`, `mapper.ts`, `megaplay.ts`, `tmdb.ts` |
| Bounded upstream/stream queues | `src/lib/limiter.ts`, `src/lib/metrics.ts` |
| Per-client rate limits | `src/lib/rate-limit.ts` (uses `hono-rate-limiter`) |
| 503/429 error envelopes + `Retry-After` | `src/lib/errors.ts`, `src/index.ts` |
| Search key normalization, episode TTL split | `src/controllers/browse.controller.ts`, `src/services/episodes.ts` |
| TMDB deadline/attempts/negative TTL | `src/providers/tmdb.ts` |
| Proxy DNS/redirect guard + stream budget | `src/services/proxy.ts`, `src/routes/proxy.route.ts` |
| String log levels, base fields, cache hit/miss | `src/lib/logger.ts`, `src/lib/observability.ts` |
| Alloy level parsing | `monitoring/alloy/config.alloy` |
| Healthcheck without spawning Bun, memory limit | `Dockerfile`, `docker-compose.yml` |
| Metrics | `src/lib/metrics.ts`, `monitoring/metrics.md`, `monitoring/metrics-sample.txt` |
| Config docs | `.env.example`, `README.md` |

Cloudflare KV code, credentials and tests were removed. `@keyv/cloudflare-kv`
was removed from `package.json`; `hono-rate-limiter` was added.

## TTLs

| Data | Default | Env |
| --- | --- | --- |
| Home / trending | 30 min | `CACHE_TTL_HOME`, `CACHE_TTL_TRENDING` |
| Search | 10 min | `CACHE_TTL_SEARCH` |
| Anime metadata | 24 h | `CACHE_TTL_DETAIL` |
| Ongoing episodes | 1 h | `CACHE_TTL_EPISODES` |
| Completed episodes | 24 h | `CACHE_TTL_EPISODES_COMPLETED` |
| TMDB / provider mappings | 7 d | `CACHE_TTL_MAPPING` |
| Resolved streams | 5 min | `CACHE_TTL_STREAM` |
| Negative/transient results | 90 s | `CACHE_TTL_TRANSIENT` |

TTLs are jittered downward by 0–10%, so a key never lives longer than the
caller asked. Stream cache TTL is unchanged at 5 minutes; signed provider URLs
are not cached beyond that.

## Redis setup (Ampere)

- For local checks, `docker-compose.redis.yml` starts a throwaway Redis bound to
  loopback with no persistence. It is not the production cache.
- Redis runs on the Ampere private network and is never published publicly.
- Start with `maxmemory 512mb`, `maxmemory-policy allkeys-lfu`.
- Bind to the private interface and allow TCP 6379 from the AMD private IP only.
- Use a dedicated ACL user and put the URL in the AMD `.env`; never commit it.
- `REDIS_URL=redis://<user>:<password>@<ampere-private-ip>:6379` (use
  `rediss://` if TLS is configured).

Application behaviour:

- One long-lived `Bun.RedisClient` per process, created at import.
- Connect and command deadlines are separate (`REDIS_CONNECT_TIMEOUT_MS`,
  `REDIS_COMMAND_TIMEOUT_MS`), offline queueing is disabled, reconnect is
  bounded (`REDIS_MAX_RETRIES`).
- Response-cache read failure returns `503 CACHE_UNAVAILABLE` with
  `Retry-After`. A short 5 s breaker fails fast without calling upstream.
- A write failure returns the value once but opens the same breaker.
- Provider-cache failures degrade to upstream fetches; the response cache in
  front of them is the admission guard.

## Overload controls

| Env | Default | Meaning |
| --- | --- | --- |
| `UPSTREAM_CONCURRENCY` | 6 | Global provider/upstream calls in flight |
| `UPSTREAM_QUEUE_MAX` | 100 | Queued provider calls before 503 |
| `UPSTREAM_QUEUE_WAIT_MS` | 5000 | Max wait for a provider slot |
| `STREAM_CONCURRENCY` | 16 | Concurrent media streams |
| `STREAM_QUEUE_MAX` | 16 | Queued media streams before 503 |
| `RATE_LIMIT_BROWSE_PER_MIN` | 300 | Per-client home/trending/search |
| `RATE_LIMIT_ANIME_PER_MIN` | 120 | Per-client anime routes |
| `RATE_LIMIT_PROXY_PER_MIN` | 1200 | Per-client proxy routes |
| `TRUST_PROXY` | unset | `1` trusts `X-Forwarded-For` from a configured proxy |
| `TRUSTED_PROXY_IPS` | empty | Peer IPs/wildcards allowed to set the client IP |
| `API_MEMORY_LIMIT` | 384m | Compose memory limit |

- Episodes probing starts at 2 concurrent probes per group; the global limiter
  caps the rest.
- TMDB: 6 s total deadline per HTTP call, 2 attempts, jittered backoff, honors
  `Retry-After`, and caches negative results for 90 s.
- Proxy targets are checked for scheme/private hosts, resolved via DNS when
  `PROXY_DNS_GUARD` is on, and redirects are followed manually with each hop
  validated (max 3).
- `/health` stays a plain in-process JSON response; the Docker/Compose
  healthcheck uses BusyBox `wget` instead of starting a second Bun process.

## Production checklist (manual, per host)

- Set `REDIS_URL` to the Ampere private address and `CACHE_DISABLED=0`. If the
  process starts in production without a Redis backend it logs
  `redis_cache_disabled` at error level and serves **uncached** — that is the
  load path that caused the incident.
- **Set `TRUST_PROXY=1` and `TRUSTED_PROXY_IPS` to the actual proxy address or
  subnet** when Cloudflare/Nginx sits in front. With the default `TRUST_PROXY=0`
  every client appears to come from the proxy peer, so all users share one
  per-client rate-limit bucket and normal traffic can produce 429s.
- Confirm `API_MEMORY_LIMIT`, `UPSTREAM_CONCURRENCY` and `STREAM_CONCURRENCY`
  match the measured load-test budget before raising traffic.

## Logging

- Pino emits `"level":"info"` (string) instead of numeric levels.
- Base fields: `service=anveshna-api`, `env`, `version`.
- ISO timestamps, `msg` key, JSON to stdout. `pino-pretty` is development-only.
- Access log: method, route pattern, path, status, `duration_ms`, cache
  hit/miss, request id. 2xx/3xx info, 4xx warn, 5xx error.
- Alloy promotes the string `level` to a low-cardinality label and keeps
  `service` as a label. Request IDs, URLs and IPs stay in the log body only.

## Rollback

1. Revert the branch/commit and redeploy the previous image tag.
2. Restore the previous `.env`: the old image needs `CF_*` variables; the new
   image ignores them.
3. Do **not** re-enable Cloudflare KV silently in the new image; KV support was
   removed deliberately. If Redis is the problem, roll back the image rather
   than pointing the new image at KV.
4. Keep Redis running for the rollback window only if another service uses it;
   otherwise stop it after the old image is healthy.

## Tests

- Unit: `tests/lib/cache.test.ts`, `tests/lib/cache.metrics.test.ts`,
  `tests/lib/limiter.test.ts`, `tests/lib/logger.test.ts`,
  `tests/providers/tmdb.fetch.test.ts`.
- Redis-down is simulated with a backend that throws; the cache must throw
  `CacheUnavailableError` and not call the loader again while the breaker is
  open.
- Slow/bounded provider work is covered by the limiter tests.
- Load: `tests/load/k6.js` (gradual ramp, run off the AMD host).

## Locally verified (throwaway `redis:7-alpine` container)

- `SET`/`GET` round-trip through the native Bun client works, key prefix is
  `anveshna:v2:`, and the stored TTL is jittered downward (120s requested ->
  113s observed).
- Payloads over `CACHE_MAX_PAYLOAD_BYTES` are skipped with a warning, not thrown.
- With Redis stopped, a cache read fails in ~500ms (`REDIS_CONNECT_TIMEOUT_MS`),
  throws `CacheUnavailableError`, calls the loader **zero** times, and the
  breaker rejects the next request immediately.

## Not verified

- Real Redis connectivity/ACLs/TLS and latency from AMD.
- Redis memory/eviction behaviour under production key volume.
- True command timeouts in Bun's Redis client (implemented as a `Promise.race`;
  a timed-out command may still complete server-side).
- DNS guard behaviour against a real resolver and redirect chains.
- Alloy `stage.labels` parsing with the deployed Alloy version.
- Compose `mem_limit` enforcement on the VM's Docker version.
- Whether 120/1200 per-minute client limits fit real traffic; tune after the
  load test.
- Episode list is cached under `episodes:v3:`; nothing warms it after a Redis
  flush, so the first requests after a cold start still fan out to TMDB/MegaPlay
  (bounded by `UPSTREAM_CONCURRENCY`).
