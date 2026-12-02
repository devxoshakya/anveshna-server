# Anveshna Server — Agent Guide

Read this before changing the API. It records the architecture, the API
contract, and every decision made while expanding the service.

## What this service is

A read-only REST facade for the Anveshna anime UI. It combines the public
AniList GraphQL API with three streaming providers and a small MAL enrichment
layer:

- AniList: listings, characters, relations, recommendations, tags, studios,
  external links, trailer, rankings, next airing data.
- Anikoto: title/slug-based sub, dub and raw servers.
- MegaPlay: AniList/MAL-ID-native sub, dub and raw streams.
- DesiDub: title/slug-based Hindi and regional dub servers, plus MP4 sources.
- MAL: score and picture gallery only.

The service runs on Bun in Docker on a VM. Cloudflare Workers/Wrangler are no
longer part of the deployment.

## Stack

- Bun (runtime, install, dev watch, and tests; no build step)
- Hono + `@hono/node-server`
- Zod (request validation and OpenAPI schemas)
- `hono-openapi` (`describeRoute`, `validator`, `openAPIRouteHandler`)
- `@scalar/hono-api-reference` (Scalar docs)
- `axios` + `cheerio` for provider scraping
- `crypto-js` for stream decryption
- Docker + Docker Compose

## Commands

```sh
bun install
bun run dev        # Bun --watch on src/server.ts
bun test           # every test under tests/
bun run typecheck  # tsc --noEmit
bun run start      # runs src/server.ts directly
docker build -t anveshna-server .
docker compose up -d
```

## Architecture

Dependency direction:

```
routes -> controllers -> services -> AniList / Anikoto / MegaPlay / DesiDub / MAL
                |             |
              mappers      providers + proxy
                |
             schemas
```

```
src/
  index.ts                    App wiring, CORS, docs, error handling
  server.ts                   Node HTTP server + graceful shutdown
  routes/
    index.ts                  Mounts API route groups
    home.route.ts             HTTP metadata + validation + controller call
    trending.route.ts
    search.route.ts
    anime.route.ts            Detail, episodes and streams
    proxy.route.ts            HLS, subtitle and video proxies
  controllers/
    home.controller.ts        Home orchestration
    browse.controller.ts      Trending and search
    anime.controller.ts       Detail, episodes, streams
  services/
    anilist.ts                GraphQL queries, upstream types, timeout
    detail.ts                 Full detail + MAL enrichment
    episodes.ts               Merged provider episode list
    streams.ts                Aggregated stream resolution
    proxy.ts                  HLS rewrite, binary segment proxy, SRT -> VTT, SSRF guard
  mappers/
    anime.ts                  AniList Media -> API Anime, pagination
    detail.ts                 Detail sections and compact relation media
  providers/
    http.ts                   Axios clients, optional FlareSolverr cookies
    cache.ts                  In-memory TTL cache
    mapper.ts                 AniList/MAL -> provider titles and slugs
    anikoto.ts                Search, episodes, servers, stream resolution
    megaplay.ts               ID-native MegaPlay stream resolution
    desidub.ts                DesiDub search, episodes, servers, embeds
    mal.ts                    MAL score + picture gallery
  schemas/
    anime.ts                  List response schemas
    detail.ts                 Detail response schemas
    episodes.ts               Episode response schemas
    streams.ts                Stream response schemas
    params.ts                 Query/path schemas and defaults
    error.ts                  Error schema
  lib/
    validate.ts               Shared query/path validators + error envelope
    url.ts                    Public base URL for proxy links
  utils/
    season.ts                 UTC season/year helpers
tests/
  app.test.ts
  controllers/
  mappers/
  providers/
  routes/
  schemas/
  services/
  utils/
  fixtures.ts
```

Rules:

- A route never calls AniList or a provider directly. It validates, sets cache
  headers, and delegates to a controller.
- A controller never builds GraphQL, scrapes HTML, or resolves streams. It calls
  a service or provider and maps the result.
- Controllers accept optional dependency objects for tests. Keep the default
  wiring in the parameter default.
- The AniList service owns the AniList URL, query text, timeout, and upstream
  errors. Provider modules own their provider URLs and parsing.
- Response Zod schemas are the API contract. Change the schema, mapper, and docs
  together.
- Keep GraphQL selections limited to fields the API returns. Do not add
  `MediaFields` fields without exposing them in the mapper and schema.
- Add one route file per page group. Keep controllers stateless.
- Add a test when a new branch, loop, parser, or mapping rule is introduced.

### Adding an endpoint

1. Add query/response schemas in `src/schemas/`.
2. Add or reuse a service function in `src/services/`.
3. Add a controller in `src/controllers/` and accept an optional dependency
   object.
4. Add a route in `src/routes/` with `describeRoute` + validators.
5. Register the route group in `src/routes/index.ts`.
6. Add a mapper/provider test if the response shape changes.
7. Run `bun test` and `bun run typecheck`. Docs regenerate automatically.

## API contract

### Envelopes

List endpoints:

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "perPage": 21,
    "hasNextPage": true,
    "lastPage": 238,
    "total": 5000
  }
}
```

Home:

```json
{
  "data": {
    "trending": [],
    "popular": [],
    "topRated": [],
    "topAiring": [],
    "upcoming": []
  },
  "pagination": { "...": "trending pagination" }
}
```

Detail, episodes and streams use `{ "data": ... }`. Errors:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "perPage: Too big..." } }
```

Codes: `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `UPSTREAM_ERROR` (502),
`INTERNAL_ERROR` (500), `HTTP_ERROR`.

### Page query parameters

Common:

- `page`: integer >= 1, default 1.
- `perPage`: integer 1..50, default 24 (home), 21 (trending), 17 (search).

`/api/home`: `page`, `perPage`. Shelves are fixed at 6 items.

`/api/trending`: `page`, `perPage`, `season`, `year`.
`season` is one of `WINTER`, `SPRING`, `SUMMER`, `FALL`; defaults to the
current UTC season. `year` defaults to the current UTC year.

`/api/search`:

- `q`: optional title query.
- `genres`: optional comma-separated list, e.g. `Action,Fantasy`.
- `season`, `year`, `format`, `status`, `sort`.
- `format`: `TV`, `TV_SHORT`, `MOVIE`, `SPECIAL`, `OVA`, `ONA`, `MUSIC`.
- `status`: `FINISHED`, `RELEASING`, `NOT_YET_RELEASED`, `CANCELLED`, `HIATUS`.
- `sort`: `TRENDING_DESC`, `POPULARITY_DESC`, `SCORE_DESC`, `START_DATE_DESC`,
  `FAVOURITES_DESC`, `TITLE_ROMAJI`, `TITLE_ENGLISH`; default
  `POPULARITY_DESC`.

### Anime list object

Flat shape, compatible with the fields the existing UI reads:

```ts
{
  id, alId, malId,
  title: { romaji, english, native, userPreferred },
  description, image, cover, coverImage, color,
  type: "ANIME", format, status, releaseDate, year, season,
  currentEpisode, totalEpisodes, episodes,
  rating, score, duration, popularity, genres,
  trailer: { id, site, thumbnail } | null,
  siteUrl, isAdult
}
```

`rating` and `score` both come from AniList `averageScore` (0-100), falling
back to `meanScore`. `currentEpisode` is the last aired episode
(`nextAiringEpisode.episode - 1`), the total for finished shows, otherwise null.
`image` is `coverImage.large` (or `extraLarge`). `cover` is `bannerImage`, then
`extraLarge`, then `image`, so hero consumers normally see distinct art.

### `/api/anime/:id`

Returns one `data` object: the list anime shape plus:

```ts
{
  bannerImage, endDate, source, countryOfOrigin, favourites, synonyms,
  tags: [{ id, name, description, category, rank, isGeneralSpoiler, isMediaSpoiler, isAdult }],
  studios: [{ id, name, siteUrl, isMain }],
  relations: [{ relationType, media: AnimeSummary }],
  characters: {
    hasNextPage,
    items: [{
      id, role, name: { full, native, alternative }, image, description, siteUrl,
      voiceActors: [{ id, name, nativeName, image, language }]
    }]
  },
  recommendations: [{ rating, media: AnimeSummary }],
  externalLinks: [{ id, url, site, type }],
  streamingEpisodes: [{ title, thumbnail, url, site }],
  rankings: [{ rank, type, allTime, season, year, context }],
  nextAiringEpisode: { episode, airingAt, timeUntilAiring } | null,
  mal: {
    malId, score, scoredBy,
    pictures: [{ image, thumbnail }]
  } | null
}
```

Characters are limited to 25 per request and report `hasNextPage`.
Recommendations are limited to 12. MAL is optional; if it fails, the AniList
payload is still returned.

### `/api/anime/:id/episodes`

Returns:

```ts
{
  data: {
    anime: AnimeSummary,
    episodes: [{
      number,
      title,
      titles: { anikoto, desidub, megaplay },
      thumbnail, aired, duration, filler, recap,
      providers: {
        anikoto: { available, episodeId, servers: { sub, dub, raw } | null, dubGroups },
        megaplay: { available, episodeId, servers: { sub, dub, raw } | null, dubGroups },
        desidub: { available, episodeId, servers: { sub, dub, raw } | null, dubGroups }
      }
    }],
    summary: {
      totalEpisodes,
      anikoto: { sub, dub, raw },
      megaplay: { sub, dub, raw },
      desidub: { sub, dub, raw }
    }
  }
}
```

The `provider` query selects `anikoto`, `megaplay`, or `desidub` so callers can
load providers independently; `all` remains available for combined responses.
Episode numbers are merged from the selected provider, AniList `episodes`,
`nextAiringEpisode` and provider maxima. Titles prefer AniList
`streamingEpisodes`, then provider titles, then `Episode N`. Per-episode
`servers` are provider server counts; `summary` counts episodes that have at
least one server of that type. Server probing is capped at 50 episodes.

### `/api/anime/:id/episodes/:ep/streams`

Query:

- `type`: `sub`, `dub`, `raw`, `all`; default `sub`.
- `provider`: `anikoto`, `megaplay`, `desidub`, `all`; default `anikoto`.

Returns every successful source:

```ts
{
  data: {
    anime: AnimeSummary,
    episode,
    type,
    sources: [{
      provider, server, type, dubGroup,
      playbackMode: "hls" | "iframe" | "mp4",
      embedUrl, m3u8, hlsProxyUrl, mp4, mp4ProxyUrl, referer,
      subtitles: [{ lang, label, url, proxyUrl, default }],
      audioTracks: [{ lang, name, url, proxyUrl, default }],
      qualities: [{ label, url, proxyUrl, bandwidth, resolution }],
      availableServers, note
    }],
    failures: [{ provider, server, error }],
    providers: [{ provider, available, error }]
  }
}
```

The `provider` query selects `anikoto`, `megaplay`, or `desidub` so callers can
resolve providers independently; `all` remains available for combined
responses. Anikoto and DesiDub resolve every matching server. MegaPlay is probed
directly for each requested audio type. A failed server is reported in
`failures`; it does not fail the whole request.

### Proxy routes

- `GET /api/proxy/hls?url=&ref=`: fetches a playlist, resolves relative URIs,
  and rewrites variants, segments, `EXT-X-KEY`, `EXT-X-MAP`, `EXT-X-MEDIA` and
  iframe URIs through this API. Marks the first audio rendition as default when
  the provider forgot to. Variants and audio renditions go back through this
  route; subtitles go through `/api/proxy/subtitle`; segments, keys and init maps
  go through `/api/proxy/segment`.
- `GET /api/proxy/subtitle?url=&ref=`: returns `text/vtt`, converting SRT
  timestamps when necessary.
- `GET /api/proxy/segment?url=&ref=`: passes binary `.ts`/`.m4s` segments,
  encryption keys and init maps through untouched. Never rewrite these as
  playlists.
- `GET /api/proxy/video?url=&ref=`: forwards `Range` and returns the upstream
  status/body/range headers for MP4 playback.
- All proxies reject non-HTTP schemes and obvious private-network hosts.

## Caching

API responses use Cloudflare KV with a small in-process L1 cache. Configure
`CF_ACCOUNT_ID`, `CF_KV_NAMESPACE_ID`, and `CF_API_TOKEN` in `.env`. Without a
token, API responses fall back to process-local caching. Cache entries expire
according to the configured TTLs:

- Mapping: 24 hours (`CACHE_TTL_MAPPING`).
- Episode lists: 1 hour (`CACHE_TTL_EPISODES`).
- Resolved streams: 5 minutes (`CACHE_TTL_STREAM`).

Response `Cache-Control`:

- Home: 5 minutes.
- Trending: 10 minutes (existing route).
- Search: 1 minute (existing route).
- Detail: 6 hours.
- Episodes: 1 hour.
- Streams: 5 minutes.
- HLS playlist proxy: 30 seconds.
- Subtitle proxy: 1 hour.

Errors are not cached. Provider scraper internals keep their own short-lived
in-process caches.

## Deployment

The Dockerfile uses `oven/bun:1-alpine`, installs production dependencies, and
runs `bun src/server.ts` directly. No build artifact is produced. Docker Compose
loads runtime configuration from `.env`; start from `.env.example`.

`docker-compose.yml` runs the API and exposes port 3000. FlareSolverr is an
optional `desidub` profile because it includes Chromium and is much larger than
the API image. GitHub Actions tests and publishes `linux/amd64` to GHCR in
parallel, then deploys the image to the Oracle VM over SSH. The VM keeps its own
`.env`; the workflow only copies the Compose file and pulls the commit-tagged
image.

## Decisions log

1. **Bun/Docker supersedes Workers.** AniList direct calls do not work from
   Cloudflare Worker IPs, and the ported scrapers need Node-compatible APIs
   (`vm`, `https`, `Buffer`, `crypto`). The service runs on Bun in Docker on a VM.
   Wrangler config and the Workers dependency were removed.
2. **Run TypeScript directly.** Bun executes `src/server.ts` without a build
   step, and Docker includes only production dependencies and source.
3. **Anivault scrapers were ported, not proxied.** Anikoto, MegaPlay and DesiDub
   live in `src/providers/`. Anivault is a porting source, not an upstream
   service. AnimeHeaven and ZokoAnime were intentionally excluded.
4. **Page endpoints keep their contract.** `/api/home`, `/api/trending` and
   `/api/search` keep the existing response envelope, defaults and UTC season
   logic.
5. **Detail is one payload.** `/api/anime/:id` returns the hero, synopsis,
   about, tags, studios, relations, characters/voice actors, recommendations,
   artwork, trailer, external links, rankings, next episode and MAL score in one
   response. It does not force the client to fan out.
6. **Episodes are merged, not provider-specific.** One route returns Anikoto,
   MegaPlay and DesiDub availability with AniList titles/thumbnails. Provider
   server counts are probed for up to 50 episodes to avoid turning long shows
   into hundreds of scrapes.
7. **Streams return every source.** The stream route resolves all matching
   servers, not a single best result. Per-server failures are part of the
   response so the UI can fall back without losing successful sources.
8. **MAL is intentionally narrow.** MAL supplies only the score and picture
   gallery. AniList supplies characters, relations, recommendations and the rest
   of the metadata. MAL requests are serialized with a delay because MAL rate
   limits aggressively.
9. **DesiDub needs a Cloudflare solver.** DesiDub is behind a managed challenge.
   `makeClient(..., true)` uses `FLARESOLVERR_URL` when present and caches
   clearance cookies for 25 minutes. Without it, DesiDub is reported unavailable
   and the request still succeeds. FlareSolverr is an optional separate
   container, not part of the small API image.
10. **Provider mapping is title-based where required.** Anikoto and DesiDub have
    no AniList mapping, so `getSiteIds` searches their sites and scores title
    candidates. Exact matches win; when a base show and its sequels all match,
    the shortest prefix match is chosen. Unrelated equal candidates are refused
    rather than guessed.
11. **Anikoto tie-breaking is explicit.** Search results for a base title often
    include the series, specials and every sequel. The mapper picks an exact
    match first, then the shortest prefix match. This is why "Jujutsu Kaisen"
    resolves to the TV series rather than failing on ambiguity.
12. **Unset GraphQL variables are omitted, not null.** AniList treats explicit
    `null` as a filter (for example `search: null`), which returned empty pages
    during testing. `fetchMediaPage` only adds variables that have values. Do not
    "simplify" this back to nulls.
13. **Response shape stays UI-friendly.** The legacy frontend reads flat fields
    such as `title.english`, `image`, `coverImage`, `color`, `rating`,
    `totalEpisodes`, and `malId`/`alId`. Detail adds structured sections but
    keeps the flat list fields.
14. **Adult content is always excluded.** Every AniList query sends
    `isAdult: false`.
15. **Descriptions are sanitized server-side.** AniList descriptions contain
    HTML (even with `asHtml: false`, typically `<br>`). The mapper converts
    `<br>`/`</p>` to newlines and strips all tags, returning plain text. Render
    the field as text.
16. **Consistent validation errors.** `validateQuery` and `validateParams` wrap
    `hono-openapi` validators and return `{ error: { code, message } }` for 400s.
    Zod schemas power both runtime validation and OpenAPI docs.
17. **Upstream failures do not leak internals.** `UpstreamError` logs the real
    AniList message server-side and returns a generic `UPSTREAM_ERROR` 502.
    AniList requests time out after 10 seconds. Provider failures are usually
    caught per provider/server.
18. **Docs stack.** `hono-openapi` generates `/openapi.json`;
    `@scalar/hono-api-reference` renders `/docs` with the `mars` theme.
    `defaultValidationErrorResponse` is disabled because the app provides its
    own error envelope schema per route.
19. **API responses use Cloudflare KV.** A small in-process cache avoids a KV
    round trip for hot requests. API response TTLs are configurable via `.env`;
    provider scraper internals still use short-lived in-memory caches.
20. **CORS is open and there is no auth.** The API is public, read-only, and
    serves no user data. Do not add `X-API-Key` compatibility unless a real
    private consumer appears.
21. **The proxies are public but guarded.** HLS/subtitle/segment/video proxies
    reject non-HTTP schemes and obvious private-network hosts. This is not a full
    egress firewall; add network-level egress rules on the VM for stronger
    isolation. Playlists and binary resources use separate routes so a segment,
    key or init map is never corrupted by the m3u8 rewriter.
22. **Playback is now in scope.** The earlier "no playback work" decision was
    superseded. `/watch` pages, downloads and history remain out of scope, but
    stream resolution, subtitles, dub tracks and proxies are supported.
23. **Tests live in one folder.** `tests/` mirrors the source layers. Controller
    and service tests inject dependencies instead of hitting the network. Route
    tests use `app.request` with a stubbed global `fetch` where useful. Live
    provider/AniList calls are not part of the test suite.
24. **Proxy URLs use the request origin by default.** Behind a reverse proxy,
    set `PUBLIC_BASE_URL`; otherwise the HLS/subtitle/video URLs would point at
    the container host instead of the public hostname.
25. **No build-time JSON Schema shim.** Bun runs TypeScript directly, so there
    is no bundling step and no `zod-to-json-schema` runtime dependency. OpenAPI
    generation uses the existing Zod 4 integration.

## Out of scope / known limits

- No durable cache and no background refresh.
- No request-level rate limiting; Cloudflare/provider limits apply.
- No retry on AniList 429/5xx; the client gets a 502. Provider calls have
  per-request timeouts and per-server failures.
- No image proxying; AniList/MAL CDN URLs are returned directly.
- No playback history, downloads or `/watch` pages.
- DesiDub requires an optional FlareSolverr container.
- Live provider availability depends on their uptime and HTML changes.
- Proxy targets are checked for obvious private hosts, but DNS rebinding and
  redirects are not fully prevented. Use VM egress rules if this matters.
- The detail route returns 25 characters and 12 recommendations per request.

## Change checklist

- [ ] Schema, mapper, provider, and OpenAPI descriptions updated together.
- [ ] `bun test` passes.
- [ ] `bun run typecheck` passes.
- [ ] `bun src/server.ts` starts successfully.
- [ ] `/openapi.json` includes the route and `/docs` renders.
- [ ] Docker image builds and `/health` is healthy.
- [ ] New decisions recorded in this file.
