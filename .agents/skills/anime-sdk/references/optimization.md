# Optimize for upstream call count first

## Query plan

1. Home: one browse call per requested shelf, small page size (12–20), independent shelves can load separately; lazy-load nonvisible shelves. Don't fetch full metadata for every card.
2. Search: debounce 250–400 ms client-side, trim/collapse whitespace, cancel stale input requests, cap results and query length, optionally keep last successful public response. Never refetch the same term on every render.
3. Details: request metadata once; cache it; fetch episodes only if displayed. Use metadata enrichments before adding a new upstream client.
4. On an authorized watch page: reuse known provider unit IDs when appropriate; resolve only the selected unit and language. Don't resolve all episodes or all providers preemptively. Tracks only when needed and supported.
5. Reuse a shared mapping cache; avoid rerunning the cross-ID waterfall. Do not assume `MappingClient` caches all metadata or provider calls: add endpoint caching separately where useful.

## Suggested cache policies (tune against freshness, terms, and metrics)

| Data | Starting TTL | Notes |
|---|---|---|
| public search | 5–15 min | normalized key; short negative cache only for confirmed empty result |
| trending/popular shelves | 5–15 min | seasonal/top may use longer TTL |
| metadata details | 1–6 h | refresh releasing titles more often |
| ongoing episode list | 2–10 min | avoid missing a new release |
| completed episode list | 1–6 h | invalidate on provider change |
| verified mappings | 24 h–7 d | namespace by provider/version; shorter for fuzzy results |
| track labels | 5–15 min | actual subtitle URLs may expire; don't cache signed URLs |
| resolved media URLs | off by default | if permitted and expiry is known, cache less than remaining lifetime with safety margin |
| errors/timeouts/429 | never as successful data | stale public metadata may be served with explicit freshness marker |

Key dimensions: schema version, operation, catalogue/provider, opaque ID, normalized query, page, kind, year/season/format, language, and any response-changing region/tenant/auth dimension. Avoid cross-user leakage. Use structured serialized keys or hash them, not naive colon splits on opaque IDs. `undefined` is a cache miss for `SdkCache`; `null` is a hit. When SDK-generated keys are not versioned, prepend a namespace in your adapter. A server `cache` and a `MappingClient` cache are separate wiring points.

Use existing Redis or cache service on Node; a bounded Map can be enough on one small instance. Workers: Cache API for public GET response caching local to a data center; KV for longer-lived globally read-heavy data (eventually consistent, not a lock); Durable Objects for coordination only when needed. Do not hold request-bound fetch promises in Worker globals. KV minimum expiration constraints and costs apply; short stream TTLs are not a good KV use case.

## Concurrency, deadlines and failure

- On Node, a shared public `HttpClient` preserves rate-limit state. Do not mutate its default cookies or headers with per-user values. Separate credential contexts.
- SDK retry defaults can cause multiplied work; for interactive calls start with `retry: { maxAttempts: 2 }`, 5-second per-call timeout, and 8–12-second overall deadline. These are suggestions. Preserve Retry-After and use cancellation; do not wrap SDK calls in another unconditional retry loop.
- SDK has a per-host rate limiter and provider concurrency machinery. Do not turn those off. Bound application fan-out (e.g. 2–3 independent operations); use `Promise.allSettled` for independent optional shelves and propagate cancellation. A mapping operation can fan out internally; budget accordingly.
- In Node, consider per-key single-flight for identical anonymous requests with bounded in-flight entries, but don't let one subscriber's AbortSignal cancel everyone. In Workers keep deduplication within a request unless using an explicit coordination primitive.
- Fallback is a controlled, sequential, approved-provider operation. Try another source only for classified unavailability or empty verified results, once and within the remaining budget. Never evade access restrictions, 401/403, 429 or cancellation via provider/proxy rotation. Circuit-break persistently unhealthy providers; a per-process circuit is not global.
- Mapping knobs (`fuzzyConcurrency`, `fuzzyCandidateLimit`, `minSimilarity`) are available in reviewed source. Tune only using match accuracy and network count; don't disable mapping services blindly or lower matching thresholds to hide errors.

## Measure

Record latency p50/p95, logical operation count, actual upstream fetch count, retries, cache hit/miss, error category, provider, mapping method and fallback frequency. Use a request correlation ID. Never log signed URLs, Authorization/Cookie headers, proxy signatures or full user queries by default. Capture a small before/after workload, cold and warm separately; don't invent speedups. Add heavier infrastructure only when the numbers justify it.
