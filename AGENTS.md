# Anveshna Server — Agent Guide

Read this before changing the API. It records the architecture, the API
contract, and every decision made while expanding the service.

## What this service is

A read-only REST facade for the Anveshna anime UI. It combines the public
AniList GraphQL API with two streaming providers and a small MAL enrichment
layer:

- AniList: field-selected listings, 25-field detail, relations,
  recommendations, studios, trailer and next airing data.
- Anikoto: title/slug-based sub, dub and raw servers.
- MegaPlay: AniList/MAL-ID-native sub, dub and raw streams.
- MAL: the bulk episode list used for episode metadata fallbacks.
- TMDB: episode title, description, release date and high-resolution still
  (optional, needs `TMDB_API_KEY`).
- AniSkip: intro/outro skip times for stream responses, keyed by MAL ID and
  episode number.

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
routes -> controllers -> services -> AniList / Anikoto / MegaPlay / MAL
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
    detail.ts                 One-query detail DTO
    episodes.ts               Merged provider episode list
    streams.ts                Aggregated stream resolution
    proxy.ts                  HLS rewrite, binary segment proxy, SRT -> VTT, SSRF guard
  mappers/
    anime.ts                  Compact/expanded/search DTOs, pagination
    detail.ts                 Detail, relation and recommendation DTOs
  providers/
    http.ts                   Axios clients for provider origins
    cache.ts                  Redis-backed provider cache (async get/set)
    mapper.ts                 AniList/MAL -> provider titles and slugs
    anikoto.ts                Search, episodes, servers, stream resolution
    megaplay.ts               ID-native MegaPlay stream resolution
    mal.ts                    MAL score, pictures and episode rows
    tmdb.ts                   Episode metadata (title, description, air date, still)
    aniskip.ts                Intro/outro skip times by MAL ID + episode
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
    cache.ts                  Redis-backed response cache + bounded in-flight dedupe
    redis.ts                  Long-lived Bun Redis client, deadlines, key prefix
    limiter.ts                Bounded provider/stream concurrency queues
    errors.ts                 Cache/overload/rate-limit errors and statuses
    rate-limit.ts             Per-client limits for expensive routes
    logger.ts                 Pino logger, redaction, request-scoped context
    metrics.ts                Shared registry, provider/cache/proxy metrics
    observability.ts          Request id, access logs, HTTP metrics, /metrics auth
  utils/
    season.ts                 UTC season/year helpers
monitoring/
  metrics.md                  Metric and log contract, PromQL, overhead
  metrics-sample.txt          Representative /metrics exposition
  alloy/                      Alloy Docker log pipeline + independent Compose
  loki/                       Single-binary Loki config + Compose (A1)
  prometheus/                 Authenticated Anveshna scrape fragment
  grafana/                    Optional Loki data source provisioning
  DEPLOYMENT.md               Host topology, firewall, deploy order, rollback
  TROUBLESHOOTING.md          Symptom-based operational checks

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
    "topAiring": [],
    "upcoming": []
  }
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
- `perPage`: integer 1..50. Defaults: 24 (compact trending, popular, top
  rated), 21 (expanded trending), 17 (search).

`/api/home` takes no query parameters. It returns six top-airing anime and six
upcoming anime for the next UTC season.

`/api/trending`: `view`, `page`, `perPage`, `season`, `year`.
`view` is `compact` (9 fields) or `expanded` (15 fields) and defaults to
`expanded`; each view has its own GraphQL query and cache entry. `season` is one
of `WINTER`, `SPRING`, `SUMMER`, `FALL`; defaults to the current UTC season.
`year` defaults to the current UTC year. Sorting stays `TRENDING_DESC`.

`/api/popular`: `page`, `perPage`; all-time popularity sort.
`/api/top-rated`: `page`, `perPage`; score sort.

`/api/search`:

- `q`: optional title query.
- `genres`: optional comma-separated list, e.g. `Action,Fantasy`.
- `season`, `year`, `format`, `status`, `sort`.
- `format`: `TV`, `TV_SHORT`, `MOVIE`, `SPECIAL`, `OVA`, `ONA`, `MUSIC`.
- `status`: `FINISHED`, `RELEASING`, `NOT_YET_RELEASED`, `CANCELLED`, `HIATUS`.
- `sort`: `TRENDING_DESC`, `POPULARITY_DESC`, `SCORE_DESC`, `START_DATE_DESC`,
  `FAVOURITES_DESC`, `TITLE_ROMAJI`, `TITLE_ENGLISH`; default
  `POPULARITY_DESC`.

### Listing projections

All listing endpoints are field-whitelisted; they do not return the legacy flat
object or aliases.

Compact (`/api/trending?view=compact`, `/api/popular`, `/api/top-rated`):

```ts
{
  id,
  title: { english, romaji, userPreferred },
  image, color, format, status, year, totalEpisodes, rating
}
```

Expanded (`/api/trending`, the default view): compact plus
`cover, currentEpisode, description, genres, duration, season`.

Top airing (`/api/home`): expanded minus `season`.
Upcoming (`/api/home`): compact plus `season` and
`startDate: { year, month, day }`.

`image` is `coverImage.large`; `cover` is `bannerImage`, then the poster.
`rating` is AniList `averageScore` (0-100). `currentEpisode` is the last aired
episode (`nextAiringEpisode.episode - 1`), the total for finished shows,
otherwise null. Pagination is always AniList's actual `pageInfo`, per endpoint.

`/api/search` keeps the original flat object below; it has no projection
parameter.

### Search anime object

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

### `/api/anime/:id`

Returns one `data` object with exactly 25 top-level fields:

```ts
{
  id, malId,
  title: { english, romaji, userPreferred },
  image, cover, description, genres,
  format, status, rating, totalEpisodes, currentEpisode,
  nextAiringEpisode: { episode, airingAt, timeUntilAiring } | null,
  duration, season, year,
  startDate: { year, month, day } | null,
  endDate: { year, month, day } | null,
  countryOfOrigin, isAdult,
  studios: [{ name }],
  trailer: { id } | null,
  siteUrl,
  relations: [{
    relationType: "PREQUEL" | "SEQUEL",
    media: { id, title, image, cover, format, year }
  }],
  recommendations: [{
    rating,
    media: { id, title, image, color, format, status, year, totalEpisodes, rating }
  }]
}
```

Only PREQUEL and SEQUEL relations are returned. Recommendations are limited to
12. Characters, tags, external links, streaming episodes, rankings and the MAL
score gallery are not part of this payload; the one detail GraphQL query
contains none of them. `malId` is the AniList `idMal`. `nextAiringEpisode` is
AniList's scheduling data (episode number, `airingAt` Unix seconds,
`timeUntilAiring` seconds) and is `null` once a show has finished; it is the
client's countdown source and the server's cache-expiry input.
`timeUntilAiring` is recomputed from `airingAt` on every response, so a cached
payload never reports a countdown from when it was loaded.


### `/api/anime/:id/episodes`

Returns:

```ts
{
  data: {
    provider,
    probed,
    anime: AnimeSummary,
    nextAiringEpisode: {
      episode,
      airingAt,
      timeUntilAiring
    } | null,
    episodes: [{
      number,
      title,
      description,
      titles: { anikoto, megaplay },
      thumbnail, aired, duration, filler, recap,
      providers: {
        anikoto: { available, episodeId, servers: { sub, dub, raw } | null },
        megaplay: { available, episodeId, servers: { sub, dub, raw } | null }
      }
    }],
    summary: {
      totalEpisodes,
      anikoto: { sub, dub, raw },
      megaplay: { sub, dub, raw }
    }
  }
}
```

The episode list is built from MegaPlay's AniList/MAL episode range (1..N), but
only aired episodes are returned: a known air date must not be in the future,
and an undated episode counts as aired when its number is within AniList's
aired count. An episode airing today is included only once TMDB has a still and
a real (non-`Episode N`) title; otherwise it is held back until the next
request. `summary.totalEpisodes` stays the published total, so it can exceed
`episodes.length` for a show that is still airing. MegaPlay has no episode-list
endpoint, so the published MAL/AniList total is what MegaPlay can address. `provider` only selects extra Anikoto
availability to merge (default `megaplay`). Every episode is enriched
from TMDB (title, description, release date, high-quality still), then MAL
episode rows (title, air date, filler, recap), then AniList
`streamingEpisodes` (title, thumbnail), then `Episode N`. MegaPlay sub/dub
availability is probed against the player page for up to 50 aired episodes;
`probe` governs the optional Anikoto server list. Per-episode `servers` are
provider server counts; `summary` counts episodes that have at least one server
of that type. `nextAiringEpisode` is the same value the detail route returns
(`null` when nothing else is scheduled) and its `timeUntilAiring` is likewise
recomputed per response; it also selects the cache TTL.

### `/api/anime/:id/episodes/:ep/streams`

Query:

- `type`: `sub`, `dub`, `raw`, `all`; default `sub`.
- `provider`: `anikoto`, `megaplay`, `all`; default `anikoto`.

Returns every successful source:

```ts
{
  data: {
    anime: AnimeSummary,
    episode,
    type,
    skip: {
      intro: { start, end } | null,
      outro: { start, end } | null
    },
    sources: [{
      provider, server, type,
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

The `provider` query selects `anikoto` or `megaplay` so callers can resolve
providers independently; `all` remains available for combined responses.
Anikoto resolves every matching server. MegaPlay is probed directly for each
requested audio type. A failed server is reported in
`failures`; it does not fail the whole request. `skip` is a single AniSkip
lookup per episode (not per source): `op` maps to `intro`, `ed` to `outro`, and
missing times are `null`.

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

API responses use Redis on the Ampere VM with a bounded in-flight dedupe map.
Configure `REDIS_URL` in `.env`. Without it (tests/local), response caching is
off and request paths run uncached. Cache entries expire according to the
configured TTLs:

- Mapping / TMDB: 7 days (`CACHE_TTL_MAPPING`). Also used by the TMDB
  show/season cache.
- Top airing: 6 hours (`CACHE_TTL_TOP_AIRING`). Upcoming: 3 days
  (`CACHE_TTL_UPCOMING`). The two home shelves are refreshed independently.
- Trending compact / expanded: 12 hours (`CACHE_TTL_TRENDING_COMPACT`,
  `CACHE_TTL_TRENDING_EXPANDED`).
- Popular / top rated: 7 days (`CACHE_TTL_POPULAR`, `CACHE_TTL_TOP_RATED`).
- Anime detail: 24 hours (`CACHE_TTL_DETAIL`), shortened to
  `timeUntilAiring` once AniList reports a next episode, so the payload is
  rebuilt for it.
- Episode lists: 1 hour ongoing (`CACHE_TTL_EPISODES`), 30 days completed
  (`CACHE_TTL_EPISODES_COMPLETED`). An airing list uses
  `airingTtl(nextAiringEpisode, …)`: five minutes before the next episode airs,
  clamped to 60 seconds minimum and 7 days maximum. A payload whose TMDB
  metadata is incomplete is cached for 30 seconds instead.
- Search: 10 minutes.
- Resolved streams: 5 minutes (`CACHE_TTL_STREAM`).
- Negative/transient results: 90 seconds (`CACHE_TTL_TRANSIENT`).

Optimized keys are versioned (`v2:...`); the Redis store adds the
`anveshna:v2:` namespace, so the stored keys are
`anveshna:v2:home:top-airing:6`,
`anveshna:v2:home:upcoming:6:{season}:{year}`,
`anveshna:v2:trending:compact:{season}:{year}:{page}:{perPage}`,
`anveshna:v2:trending:expanded:{season}:{year}:{page}:{perPage}`,
`anveshna:v2:popular:{page}:{perPage}`,
`anveshna:v2:top-rated:{page}:{perPage}` and
`anveshna:v2:anime:v2:{id}`. Episode lists live under
`anveshna:v2:episodes:v4:{id}`. Cached values are the mapped DTOs, not upstream
payloads, so a hit needs no mapping and no AniList call.

TTLs are jittered downward by 0-10%. A Redis read failure returns a controlled
`503 CACHE_UNAVAILABLE` with `Retry-After`; a short breaker prevents an upstream
storm. See `docs/REDIS_MIGRATION.md`.

Response `Cache-Control`:

- Home: 6 hours.
- Trending: 12 hours.
- Popular / top rated: 7 days.
- Search: 1 minute.
- Detail: 6 hours, or the next airing window when that is sooner.
- Episodes: the same TTL as the cache entry (30 days once completed, the next
  airing window while airing); 30 seconds when a TMDB lookup failed transiently
  and the payload is therefore partial.
- Streams: 5 minutes.
- HLS playlist proxy: 30 seconds.
- Subtitle proxy: 1 hour.

Errors are not cached. Provider scraper internals keep their own short-lived
in-process caches.

## Deployment

The Dockerfile uses `oven/bun:1-alpine`, installs production dependencies, and
runs `bun src/server.ts` directly. No build artifact is produced. Docker Compose
loads runtime configuration from `.env`; start from `.env.example`.

`docker-compose.yml` runs the API and exposes port 3000. GitHub Actions tests
and publishes `linux/amd64` to GHCR in parallel, then deploys the image to the
Oracle VM over SSH with `docker run`. The VM keeps its own `.env`; deployment
does not require Docker Compose there.

## Decisions log

1. **Bun/Docker supersedes Workers.** AniList direct calls do not work from
   Cloudflare Worker IPs, and the ported scrapers need Node-compatible APIs
   (`vm`, `https`, `Buffer`, `crypto`). The service runs on Bun in Docker on a VM.
   Wrangler config and the Workers dependency were removed.
2. **Run TypeScript directly.** Bun executes `src/server.ts` without a build
   step, and Docker includes only production dependencies and source.
3. **Anivault scrapers were ported, not proxied.** Anikoto and MegaPlay live in
   `src/providers/`. Anivault is a porting source, not an upstream service.
   AnimeHeaven and ZokoAnime were intentionally excluded.
4. **Page endpoints keep their contract.** `/api/home`, `/api/trending` and
   `/api/search` keep the existing response envelope, defaults and UTC season
   logic.
5. **Detail is one payload.** `/api/anime/:id` returns the hero, synopsis,
   about, tags, studios, relations, characters/voice actors, recommendations,
   artwork, trailer, external links, rankings, next episode and MAL score in one
   response. It does not force the client to fan out.
6. **Episodes are merged, not provider-specific.** One route returns Anikoto and
   MegaPlay availability with AniList titles/thumbnails. Provider server counts
   are probed for up to 50 episodes to avoid turning long shows into hundreds of
   scrapes.
7. **Streams return every source.** The stream route resolves all matching
   servers, not a single best result. Per-server failures are part of the
   response so the UI can fall back without losing successful sources.
8. **MAL is intentionally narrow.** MAL supplies the bulk episode rows used by
   the episode list; the detail page no longer calls MAL (decision 37).
   AniList supplies every other field. MAL requests are serialized with a delay
   because MAL rate limits aggressively.
9. **DesiDub was removed.** The Hindi provider was dropped: its origin serves
   Cloudflare's managed challenge to every plain HTTP client (clearance cookies
   included) and was rebuilt as a client-rendered app, so it needed both a
   browser-solving proxy container and a rewritten scraper to return anything.
   The provider, its FlareSolverr dependency, its compose profile and its
   `dubGroup`/`dubGroups` response fields were removed; Anikoto and MegaPlay are
   the streaming providers. Do not reintroduce a challenge-solving container
   without revisiting this decision.
10. **Provider mapping is title-based where required.** Anikoto has no AniList
    mapping, so `getSiteIds` searches its site and scores title candidates.
    Exact matches win; when a base show and its sequels all match, the shortest
    prefix match is chosen. Unrelated equal candidates are refused rather than
    guessed.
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
19. **API responses used Cloudflare KV (superseded by decision 33).** A small
    in-process cache avoided a KV round trip for hot requests. API response TTLs
    are configurable via `.env`; provider scraper internals now share the Redis
    cache.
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
    provider/AniList calls are not part of the test suite. `axios` is mocked with
    `mock.module` where the request path itself matters; that mock must be
    registered before the provider module is imported (see
    `tests/providers/tmdb.fetch.test.ts`), because an already-imported module
    keeps its original binding.
24. **Proxy URLs use the request origin by default.** Behind a reverse proxy,
    set `PUBLIC_BASE_URL`; otherwise the HLS/subtitle/video URLs would point at
    the container host instead of the public hostname.
25. **No build-time JSON Schema shim.** Bun runs TypeScript directly, so there
    is no bundling step and no `zod-to-json-schema` runtime dependency. OpenAPI
    generation uses the existing Zod 4 integration.
26. **Episodes are MegaPlay-numbered with MAL/TMDB metadata.** MegaPlay is the
    playback source and is ID-native, so the episode list is its episode range
    (1..N, from the published MAL/AniList total) rather than a scraped Anikoto
    list. Because MegaPlay has no episode-list or metadata endpoint, TMDB
    supplies title, description, air date and a w780 still; MAL episode rows and
    AniList `streamingEpisodes` are fallbacks. MegaPlay sub/dub availability is
    confirmed by probing its player page (200 with `<title>File N` means the
    episode exists). TMDB needs `TMDB_API_KEY`; without it the fallbacks still
    produce a usable list. The `/episodes` defaults changed to
    `provider=megaplay` and `probe=true`. TMDB search runs on the title with
    any trailing season marker removed ("Attack on Titan Season 4" -> "Attack on
    Titan") because TMDB nests every season under one show, and the implied
    season is the first candidate so per-season AniList entries resolve to the
    right episodes. Network-level TMDB failures (ECONNRESET under parallel
    metadata fetches) are retried with a short backoff. If a title names a
    season TMDB does not model (Jujutsu Kaisen keeps all episodes in season 1),
    the lookup returns no data instead of borrowing another season's episode.
    When the title carries no season marker, the AniList entry's year picks the
    TMDB season (`pickSeasonForYear`), and a candidate that aired more than a
    year before that entry is rejected, so a later season never inherits an
    earlier season's overview and still. As a last resort for multi-part and
    flat seasons, the season already running in the entry's year is read in
    full and the entry's episode 1 is taken from the first episode that aired
    in that year (`sliceEpisodesFromYear`), which is how "Final Season Part 2"
    and Jujutsu Kaisen Season 2 resolve inside one TMDB season. Seasons whose
    `air_date` is missing from the show listing get one from the season endpoint
    and cache it for a day (`getSeasonAirYear`), so a split cour still matches
    its entry year. A network failure is never cached as "no TMDB data":
    `fetchEpisodeData`/`getSeasonEpisodes` report it as transient, which keeps a
    single bad request from blanking an episode's metadata for an hour.

27. **Skip times come from AniSkip, once per episode.** `api.aniskip.com` is
    keyed by MAL ID and episode number, so it is provider-independent and
    attached at the stream-response top level as `skip.intro`/`skip.outro`
    instead of being repeated per source. AniSkip failures never fail a stream;
    missing entries return `null` and are cached negatively on the episodes
    bucket.
28. **TMDB failures are transient, not facts.** TMDB drops connections and
    answers 429/5xx under parallel episode lookups (measured ~20 resets per 40
    simultaneous requests). Rate limits and gateway errors are retried with
    backoff, and a failed lookup is never cached as "no metadata": only a real
    404 is. The episode cache key is the resolved TMDB show id + season hint, so
    look-alike titles never share an entry. `getAnimeEpisodesEntry` reports
    `partial` when any lookup was transient; the response is then cached for 30
    seconds (response cache and `Cache-Control`) instead of an hour, so a blank description
    or thumbnail heals on the next request. A show search that fails is not
    cached at all, and an episode with only an overview counts as usable
    metadata. MAL `aired` dates are normalized to ISO (`YYYY-MM-DD`) so clients
    never see mixed date formats. The episode response cache key gained a `v2`
    prefix because the stored value shape changed.
29. **The episode list only contains aired episodes.** `isEpisodeVisible`
    compares the ISO air date with today's UTC date; without a date it falls
    back to AniList's aired count (`nextAiringEpisode - 1`, or the published
    total for finished shows). An episode dated today is hidden until it has a
    thumbnail and a real title, so the UI never shows a half-populated card for
    an episode TMDB has not indexed yet. The response cache key moved to
    `episodes:v3` so payloads built under the old rules cannot be served.
30. **Latency work is measured, not guessed.** Detail starts the MAL scrape as
    soon as a small `idMal` query resolves (one extra AniList call per miss,
    MAL runs alongside the detail query), the in-process cache window was 120s
    (`CACHE_TTL_L1`, removed by decision 33), MAL's scrape gap is 400ms
    (`MAL_SCRAPE_DELAY_MS`), and Anikoto/TMDB fan out 6 wide. Responses are
    gzipped with Hono's `compress`, which skips 206s and video/segment content
    types. Do not lower the MAL gap or remove the proxy exclusions without
    measuring both provider tolerance and the range requests.

31. **Observability is one registry, one log line per request.** `prom-client`
    and `@hono/prometheus` share `src/lib/metrics.ts`; request metrics use the
    `anveshna_` prefix and Hono route templates, and no URL, id, IP or request id
    is ever a label. `/metrics` is token-gated in production (`METRICS_TOKEN`),
    returns 404 when unconfigured, and is excluded from analytics and access
    logs. Pino writes JSON to stdout; `pino.transport()` is not used because its
    worker thread cannot resolve modules under Bun, so development uses the
    synchronous `pino-pretty` stream and production never imports it. The
    request middleware emits exactly one access/error line, with structured
    `errorKind`/`error`; onError only records the error. Successful segment and
    video requests log at debug. Proxy bodies are counted while streaming, never
    buffered. Bun and prom-client default collectors were verified together in
    the production Docker image; the full metric/log contract lives in
    `monitoring/metrics.md`.

32. **Deployment observability is split by host.** CI publishes `linux/amd64`,
    so the application and Grafana Alloy run on the AMD instance; Prometheus,
    Grafana and single-binary Loki run on A1. Prometheus scrapes
    `anveshna-api` directly with a bearer token from a `credentials_file`;
    Alloy collects only the `anveshna-api` container's Docker logs and writes
    them to Loki. Alloy never scrapes metrics or remote-writes to Prometheus.
    Loki stream labels stay low-cardinality (`service`, `environment`,
    `instance`); request IDs, paths, IDs and errors stay in the JSON body. Pino
    numeric levels stay numeric in the body and are exposed as `level_name`
    structured metadata. The Alloy and Loki Compose projects are independent of
    the application and of each other, so monitoring failures cannot stop the
    API. Docker socket access is a trust boundary: read-only is not sufficient
    isolation. Private IPs, the Prometheus config path and the Grafana
    provisioning path are deployment inputs, not repository constants; see
    `monitoring/DEPLOYMENT.md`.

33. **Cache storage moved to Redis on Ampere.** Cloudflare KV and the provider
    Map caches were removed after the December 8 OOM. One long-lived Bun Redis
    client serves both response and provider data under `anveshna:v2:`. Redis
    owns TTL/eviction; the app keeps only a bounded in-flight promise map. A
    Redis read failure returns `503 CACHE_UNAVAILABLE` with `Retry-After` and a
    short breaker, never an upstream fallback. TTLs are jittered downward so a
    signed URL can never outlive its requested TTL. See
    `docs/REDIS_MIGRATION.md`.

34. **Work is bounded, not just cached.** Global provider concurrency (default
    6) and stream concurrency (default 16) use bounded queues; queue-full or
    wait-exceeded returns `503 OVERLOADED`. Expensive routes have per-client
    limits (`429`). Episode probing starts at 2. Proxy redirects are followed
    manually and each hop is re-validated, with an optional DNS guard. The
    container has a 384m memory limit and `bun --smol`; the healthcheck uses
    BusyBox `wget` so it does not start a second Bun process.

35. **Log levels are strings.** Pino uses `formatters.level`, so every line has
    `"level":"info"` (trace/debug/info/warn/error/fatal). Alloy promotes that
    string to a low-cardinality label; numeric levels showed up as UNK in
    Grafana. Base fields are `service`, `env`, `version`; request ids stay in
    the body. Access logs carry method, route pattern, status, `duration_ms` and
    cache hit/miss. `LOG_LEVEL` defaults to `info`; debug is opt-in.

36. **List endpoints are field-whitelisted projections.** `/api/home` returns
    only six top-airing and six upcoming anime, cached and refreshed
    independently; `/api/trending` gained `view=compact|expanded` with separate
    GraphQL selections and cache entries, and `/api/popular` and
    `/api/top-rated` are new compact listings. Upstream GraphQL selections
    match the response (no fetch-then-trim). Search keeps its legacy flat shape
    because it has no projection parameter. Exact byte deltas are recorded in
    `API_REFACTOR_REPORT.md`.

37. **Detail is one 25-field query, no MAL fan-out.** `/api/anime/:id` selects
    only the fields it returns: core metadata, studios by name, trailer id,
    PREQUEL/SEQUEL relations, 12 recommendations and `nextAiringEpisode`. The
    small `idMal` query and the MAL score/picture scrape were removed, so a miss
    is one AniList request. Characters, tags, links and rankings were dropped
    from this payload by contract, not by accident; `nextAiringEpisode` came
    back by request (decision 40).

38. **Optimized datasets have their own TTLs and keys.** TTLs live in
    `CACHE_TTL` (`CACHE_TTL_TOP_AIRING`, `_UPCOMING`, `_TRENDING_COMPACT`,
    `_TRENDING_EXPANDED`, `_POPULAR`, `_TOP_RATED`) and are cached as mapped
    DTOs under versioned keys. New routes `/api/popular` and `/api/top-rated`
    reuse the browse rate limit. `anveshna_cache_refresh_total{dataset}` makes
    expiry-driven refreshes visible without a per-key cardinality risk.

39. **The OpenAPI document is never cached.** `/openapi.json` and `/docs` answer
    with `Cache-Control: no-store`. The spec is still built once per process,
    but a browser or CDN can no longer keep serving a document from before a
    deploy, which is what hid `/api/popular`, `/api/top-rated` and
    `/api/proxy/segment` from the docs.

40. **Cache expiry follows the broadcast schedule, and rate limits are
    honored.** `/api/anime/:id` returns AniList's `nextAiringEpisode`
    (`episode`, `airingAt`, `timeUntilAiring`) so the UI can count down without
    another API. The same value drives caching: an airing detail or episode
    list is cached until five minutes before the next episode
    (`airingTtl`, min 60s, max 7 days) instead of a fixed hour or day, and a
    completed episode list is cached for 30 days because it cannot change again.
    `Cache-Control` mirrors the chosen TTL. AniList requests now retry once on
    429/5xx when `Retry-After` is 2 seconds or less, matching TMDB's existing
    retry; a longer `Retry-After` fails fast with the usual 502 rather than
    pinning the request. The episode list now also returns `nextAiringEpisode`,
    so its cache key moved to `episodes:v4` (the payload shape changed) and the
    detail key to `anime:v2` (entries cached before the field existed would
    otherwise be served without it). Because a cached countdown ages,
    `timeUntilAiring` is recomputed from `airingAt` when the response is served,
    and the controller derives `Cache-Control` from that fresh value rather than
    from the TTL chosen when the entry was stored.

## Out of scope / known limits

- Redis is the only response cache; there is no background refresh.
- Per-client rate limits are per process (`hono-rate-limiter` memory store);
  multiple API replicas each enforce their own window. Use a shared store only
  if the API scales horizontally.
- AniList 429/5xx is retried once, and only when `Retry-After` asks for 2
  seconds or less; a longer wait returns a 502 instead of holding the request.
  Provider calls have
  per-request timeouts and per-server failures.
- No image proxying; AniList/MAL CDN URLs are returned directly.
- No playback history, downloads or `/watch` pages.
- Live provider availability depends on their uptime and HTML changes.
- TMDB multi-part matching is air-date based, so it needs TMDB air dates. When
  a later cour starts at episode 1 of the same year inside one TMDB season, the
  offset cannot be determined and the lookup returns no TMDB metadata instead
  of guessing; MAL/AniList still supply titles and dates. A season that TMDB
  publishes with no date anywhere cannot be year-matched either.
- Proxy targets are checked for obvious private hosts, but DNS rebinding and
  redirects are not fully prevented. Use VM egress rules if this matters.
- The detail route returns 12 recommendations and only PREQUEL/SEQUEL
  relations per request.

## Change checklist

- [ ] Schema, mapper, provider, and OpenAPI descriptions updated together.
- [ ] `bun test` passes.
- [ ] `bun run typecheck` passes.
- [ ] `bun src/server.ts` starts successfully.
- [ ] `/openapi.json` includes the route (served `no-store`) and `/docs` renders.
- [ ] Docker image builds and `/health` is healthy.
- [ ] New decisions recorded in this file.
- [ ] New metrics added to `monitoring/metrics.md` with bounded labels and a
      test; no label derived from ids, URLs, IPs or request ids.
