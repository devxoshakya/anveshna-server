# Cloudflare Workers: conditional compatibility

## Decision matrix

| Feature | Edge status | Action |
|---|---|---|
| `FetchTransport`, fetch, Web Crypto | intended/supported platform primitives | choose explicitly |
| Metadata search/details/browse | good candidate, SDK bundle unverified | smoke test in Wrangler and deployed Worker |
| JSON/HTML content providers, mapping | provider-dependent | verify bundle, DOM, upstream access, correctness and budgets |
| `CurlFallbackTransport` | no real subprocess support | never use it on Workers |
| `DomRegistry` / linkedom | package source auto-registers linkedom when DOMParser is missing | test actual HTML path; import success alone is not enough |
| `startServer` | Node HTTP server; no direct SDK Worker adapter documented | prefer native `fetch` handler or Hono; keep built-in server on Node |
| Downloads / ffmpeg / durable disk | not equivalent to Node runtime | use a permitted Node/Bun job |

The package manifest inspected on GitHub exposes a single root entrypoint; the root also exports server/download functionality. Even importing only metadata symbols may cause bundler dependency problems. Named imports aid tree-shaking but do not guarantee it. Do not invent a `anime-sdk/worker` or deep-import private paths. Check the installed version's export map. Workers' `node:fs` is a virtual request-scoped filesystem, not persistent VM disk; `node:child_process` import compatibility does not mean it can run binaries.

## Direct approach

Use [worker.ts](../assets/worker.ts) in an existing Worker or Hono API, and adapt [wrangler.jsonc](../assets/wrangler.jsonc). Native Workers handler is intentionally used to avoid adding Hono just for a route. The sample offers public catalogue metadata only.

Current Cloudflare docs say Node compatibility is enabled by default from compatibility date 2026-08-04 onward. For dates 2024-09-23 through 2026-08-03 opt in with `nodejs_compat`. Keep an existing project's compatibility date unless there is a reason to advance it; regression test the change. The example uses 2026-11-30.

Create a client inside each request by default: no top-level I/O, cross-request pending promises, request-bound timers or shared mutable credential context. A per-request client does not globally enforce provider rate limits. Use public GET Cache API, a shared gateway/rate limiter or Durable Object coordination if needed. For KV mapping cache, implement async get/set returning undefined on miss, use versioned keys, sensible expiry, and never write request-dependent data into an anonymous cache.

Run from the project root:

```sh
npm install anime-sdk
npx wrangler deploy --dry-run
npx wrangler dev
# In another terminal:
curl 'http://localhost:8787/health'
curl 'http://localhost:8787/search?q=Frieren'
curl 'http://localhost:8787/info?id=anilist%3A1'
curl 'http://localhost:8787/trending'
```

A dry run proves packaging, not execution. Run the same tests on an explicitly authorized deployed staging Worker; inspect logs and CPU/subrequest counts. Test rate limiting, cancellation, malformed IDs and the exact HTML provider if using one. Check current limits at https://developers.cloudflare.com/workers/platform/limits/; do not assume unlimited fetches or CPU. Mapping may make multiple upstream requests. Use `wrangler tail` or the project's observability tooling. Never repeatedly hammer a failing upstream.

## Hybrid approach (when direct import/runtime/provider is unsuitable)

```text
Frontend → Worker/Hono API → public response cache (optional)
                         └→ authenticated, trusted Node/Bun SDK service
                                └→ approved upstreams
```

Keep the origin URL fixed by deployment configuration, not controlled by users. Use HTTPS, bearer secret stored as a Worker secret, an explicit route and query allowlist, timeout, and sanitized errors. Never forward incoming Authorization headers to arbitrary upstreams. Do not expose the origin's token in client responses or URLs. Keep streaming byte delivery on the authorized origin/CDN if needed. The Worker should not buffer video files or expose an open relay.

For a Node origin, reuse `startServer` if its API matches the app, or integrate with the existing Fastify/Hono/Express server. Restrict origin access; cache only public metadata. Test Worker-to-origin failure independently. Hybrid is the recommended fallback when edge execution is not verified; it is not a means to circumvent an upstream's access rules.

## Sources

- SDK [API](https://anime-sdk.hexxt.dev/docs/api-reference/) (transport, DOM, server)
- [Package exports](https://github.com/hexxt-git/anime-sdk/blob/master/package.json), [root exports](https://github.com/hexxt-git/anime-sdk/blob/master/src/index.ts), [DOM source](https://github.com/hexxt-git/anime-sdk/blob/master/src/transport/dom.ts)
- Cloudflare [Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), [limits](https://developers.cloudflare.com/workers/platform/limits/), [fs](https://developers.cloudflare.com/workers/runtime-apis/nodejs/fs/)
