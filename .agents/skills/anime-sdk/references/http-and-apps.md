# Integration patterns and HTTP surface

Use the native SDK in a TypeScript server; don't add the built-in HTTP server if an existing backend already provides routing. Next.js: server-only module / route handler, keep provider credentials out of client bundles; Hono Workers: use fetch-only path; Fastify/Express: initialize one public client per process. Python/FastAPI and mobile: consume an authenticated Node SDK HTTP service rather than spawning a Node subprocess per call. Reuse an HTTP client/connection pool.

## Built-in Node server (metadata-only starting point)

```ts
import { AnilistMeta, FetchTransport, HttpClient, MappingClient, startServer } from 'anime-sdk';
const token = process.env.API_TOKEN;
if (!token) throw new Error('API_TOKEN required');
const http = new HttpClient({ transport: new FetchTransport(), retry: { maxAttempts: 2 } });
const mappingClient = new MappingClient(http);
startServer({ providers: [], metaProviders: [new AnilistMeta(http, { mappingClient })],
  auth: { token }, port: 3000, proxy: false });
```

Add only approved content providers if required. For a shared origin, bind or firewall access appropriately; the SDK server's token is not end-user authorization. Check installed `startServer` behavior with an empty provider registry, and use your existing router if unsupported. The official server exposes its OpenAPI document; prefer it to handwritten client types.

| Route | Parameters / purpose |
|---|---|
| `/health`, `/openapi.json` | capabilities, schema |
| `/search` | `q`, `provider` |
| `/content` | `mediaId`, `provider`; check installed OpenAPI for exact names |
| `/stream`, `/tracks` | `unitId`, `provider`, optional `language` |
| `/meta/search` | `provider`, `q` |
| `/meta/info` | `provider`, `id` |
| `/meta/content` | `provider`, `id`, `contentProvider` |
| `/meta/stream`, `/meta/tracks` | `provider`, `id`, `contentProvider`, `episode`, optional `language` |
| `/meta/browse` | `provider`, `kind`, pagination; seasonal parameters when needed |

Use URLSearchParams, preserve URNs, check 400/401/404/405/429/5xx, and treat 501 for unsupported tracks as a capability issue. Upstream failures may be wrapped by SDK server as 500; do not expose the upstream body to clients. Map errors conservatively; unknown errors are not proof of missing content.

## Authorized playback and proxy design

Use direct URLs only when the content provider permits the app's access and browser delivery. HLS, MP4, subtitles and images may have different requirements; preserve MIME type, Range/206 behavior where supported and streaming backpressure. Respect CORS and upstream access restrictions; do not disguise identity, bypass protection, or proxy arbitrary user-supplied URLs. Do not enable proxy or download routes by default. If delivering your own or licensed media, prefer an existing trusted CDN or audited restricted origin. The SDK's Node proxy offers signing and an upstream allowlist, but a signature alone is not authorization or proof of expiry; audit redirects, host validation, private/link-local IP ranges, header allowlists, expiry/replay, access controls and rate limits before deployment. Never forward cookies or secrets to untrusted domains. Public metadata and private playback have separate cache policies.

## Migrating from an old anime API

1. Inventory the existing search/details/episodes/watch DTOs and IDs.
2. Add a narrow SDK adapter behind existing endpoints. Keep catalogue ID and source unit ID separate; migrate bookmarks/watch history through verified mappings, not string replacement.
3. Preserve frontend contracts, pagination and explicit language selection. Use SDK-generated types internally, a tiny DTO at the public boundary.
4. Test a completed series, ongoing series, multi-season title, duplicate name, unavailable title and a special with fractional numbering. Roll out one endpoint at a time and monitor errors.
5. Delete duplicate old scraping/retry logic only after parity is demonstrated. Keep rollback via feature flag if the deployment warrants it.

Reference: https://anime-sdk.hexxt.dev/docs/http-server/ and https://anime-sdk.hexxt.dev/docs/proxy/.
