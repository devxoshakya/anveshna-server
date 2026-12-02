# Anveshna Server — Agent Guide

Read this before changing the API. It records the architecture, the API
contract, and every decision made while replacing the old server.

## What this service is

A read-only REST facade over the public AniList GraphQL API
(`https://graphql.anilist.co`) for the Anveshna anime UI. It exposes three
page-oriented endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/home` | Integrated home feed in one response |
| GET | `/api/trending` | One page of seasonal trending anime |
| GET | `/api/search` | Search and filter listings |

Interactive docs: `/docs` (Scalar, `mars` theme).
OpenAPI document: `/openapi.json`.
Service metadata: `/`.

## Stack

- Cloudflare Workers + Wrangler
- Hono
- Zod (request validation and OpenAPI schemas)
- `hono-openapi` (`describeRoute`, `validator`, `openAPIRouteHandler`)
- `@scalar/hono-api-reference` (Scalar docs)
- Bun for install, tests, and scripts
- TypeScript for typechecking

## Commands

```sh
bun install
bun run dev        # wrangler dev
bun test           # unit + app wiring tests
bun run typecheck  # tsc --noEmit
bun run deploy     # wrangler deploy --minify
```

## Architecture

Dependency direction:

```
routes -> controllers -> services -> AniList GraphQL
                |             |
              mappers      utils
                |
             schemas
```

```
src/
  index.ts                    App wiring, CORS, docs, error handling
  routes/
    index.ts                  Mounts the API route groups
    home.route.ts             HTTP metadata + validation + controller call
    trending.route.ts
    search.route.ts
  controllers/
    home.controller.ts        Orchestrates one home request
    browse.controller.ts      Orchestrates trending and search
  services/
    anilist.ts                GraphQL queries, fetch, upstream types, timeout
  mappers/
    anime.ts                  AniList Media -> API Anime, pagination
  schemas/
    anime.ts                  Response schemas and inferred types
    params.ts                 Query schemas and inferred types
    error.ts                  Error schema
  lib/
    validate.ts               Shared query validator + error envelope
  utils/
    season.ts                 UTC season/year helpers
```

Rules:

- A route never calls AniList directly. It validates, sets cache headers, and
  delegates to a controller.
- A controller never builds GraphQL or HTTP responses. It calls a service and
  maps the result.
- The service owns the AniList URL, query text, timeout, and upstream errors.
- Response Zod schemas are the API contract. Change the schema, mapper, and
  docs together.
- Keep GraphQL selections limited to fields the API returns. Do not add
  `MediaFields` fields without exposing them in the mapper and schema.
- Add one route file per page group. Keep controllers stateless.
- Add a test when a new branch, loop, parser, or mapping rule is introduced.

### Adding an endpoint

1. Add query/response schemas in `src/schemas/`.
2. Add or reuse a service function in `src/services/anilist.ts`.
3. Add a controller in `src/controllers/`.
4. Add a route in `src/routes/` with `describeRoute` + `validateQuery`.
5. Register the route group in `src/routes/index.ts`.
6. Add a mapper test if the response shape changes.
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

Errors:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "perPage: Too big..." } }
```

Codes: `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `UPSTREAM_ERROR` (502),
`INTERNAL_ERROR` (500), `HTTP_ERROR`.

### Query parameters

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

### Anime object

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

## Decisions log

1. **Started from scratch.** The old `src/index.ts` had duplicate
   `fetchHomePage` declarations, mixed provider code, and SDK references. It was
   replaced, not patched.
2. **Removed `anime-sdk`.** No `anime-sdk` package was present in
   `package.json` or `node_modules`; the only project reference was the README.
   The README section was deleted and Bun's lockfile remains the dependency
   source of truth. `bun remove anime-sdk` was run and was a no-op. The
   `.agents/skills/anime-sdk/` directory is harness tooling, not an installed
   dependency, and is intentionally left alone.
3. **Own endpoint structure.** The legacy `meta/anilist/*` paths are not
   reproduced. The API is page-oriented: `/api/home`, `/api/trending`,
   `/api/search`. This keeps the client simple because the UI has exactly those
   three pages.
4. **One generic collection was rejected.** A single `/api/anime` with filters
   would be more REST-purist, but it forces every client to know the exact
   filter combination for trending vs search. The convenience routes document
   that intent. Tradeoff: some controller/service reuse, no route duplication.
   When a detail page is needed, add `/api/anime/:id`; do not overload these
   paths.
5. **REST conventions.** GET only, query parameters for filters and pagination,
   `data`/`pagination` envelope, stable error envelope, JSON 404, no verbs in
   resource paths (`search` is the one accepted query-style path because it maps
   to the page and is widely understood).
6. **AniList GraphQL, only required fields.** A single shared `MediaFields`
   fragment requests exactly what the API exposes. `description(asHtml: false)`
   is requested, then sanitized further by the mapper.
7. **Home is one upstream request.** The five shelves use five aliases in one
   GraphQL operation. `Promise.all` of five requests was rejected: it would
   waste AniList rate limit and add latency.
8. **Unset GraphQL variables are omitted, not null.** AniList treats explicit
   `null` as a filter (for example `search: null`), which returned empty pages
   during testing. `fetchMediaPage` only adds variables that have values. Do not
   "simplify" this back to nulls.
9. **Response shape stays UI-friendly.** The legacy frontend reads flat fields
   such as `title.english`, `image`, `coverImage`, `color`, `rating`,
   `totalEpisodes`, and `malId`/`alId`. The API returns a normalized superset so
   the UI can move to this server without a parallel type layer.
10. **Home shelves are named** `trending`, `popular`, `topRated`, `topAiring`,
    `upcoming`. `pagination` on the home response is the trending grid
    pagination, the only shelf that pages.
11. **Page sizes are bounded.** `perPage` is capped at 50 to protect AniList and
    Workers CPU/time. Defaults match the UI: 24 home, 21 trending, 17 search.
    Home sidebars are fixed at 6.
12. **Season logic is UTC.** Seasons are Jan-Mar WINTER, Apr-Jun SPRING,
    Jul-Sep SUMMER, Oct-Dec FALL. `nextSeason` rolls FALL into WINTER of the next
    year. This corrects the legacy behavior that used the current year for an
    upcoming WINTER in December.
13. **Sort policy.** Home trending and `/api/trending` use `TRENDING_DESC`.
    Search defaults to `POPULARITY_DESC` and exposes a small safe subset of
    AniList sorts. Arbitrary `MediaSort` values are deliberately not accepted.
14. **Adult content is always excluded.** Every query sends `isAdult: false`.
15. **Descriptions are sanitized server-side.** AniList descriptions contain
    HTML (even with `asHtml: false`, typically `<br>`). The mapper converts
    `<br>`/`</p>` to newlines and strips all tags, returning plain text. This
    removes the XSS/trust-boundary risk of passing third-party HTML to a
    `dangerouslySetInnerHTML` client. Entities are left encoded; render the field
    as text.
16. **Consistent validation errors.** `validateQuery` wraps `hono-openapi`'s
    validator and returns `{ error: { code, message } }` for 400s. Zod schemas
    power both runtime validation and the OpenAPI parameter docs, so they cannot
    drift.
17. **Upstream failures do not leak internals.** `UpstreamError` logs the real
    AniList message server-side and returns a generic `UPSTREAM_ERROR` 502.
    Requests time out after 10 seconds.
18. **Docs stack.** `hono-openapi` generates `/openapi.json`;
    `@scalar/hono-api-reference` renders `/docs` with `theme: "mars"`.
    `defaultValidationErrorResponse` is disabled because the app provides its own
    error envelope schema per route.
19. **Caching is edge-only for now.** Responses set `Cache-Control`:
    home 5 minutes, trending 10 minutes, search 1 minute. There is no KV/D1
    cache. Add a durable cache only if AniList rate limits become a problem or
    responses become personalized.
20. **CORS is open and there is no auth.** The API is public, read-only, and
    serves no user data. Do not add `X-API-Key` compatibility unless a real
    private consumer appears.
21. **No playback work.** `/watch`, players, downloads, sources, and history are
    out of scope, matching `api_info.md`. No anime detail endpoint exists yet.
22. **Bun is the toolchain.** Bun installs and runs tests; Wrangler builds and
    deploys. TypeScript and `@types/bun` are dev dependencies so
    `bun run typecheck` works. Worker code avoids Node-only APIs. The
    pnpm-only `pnpm-workspace.yaml` was removed because there is no pnpm lockfile
    and `bun.lock` is now the single dependency lock.
23. **Tests are deterministic.** Unit tests cover seasons and mapping; app tests
    cover OpenAPI, Scalar wiring, validation, and 404 behavior. Live AniList
    calls are intentionally not in the test suite to avoid flaky network tests.
24. **OpenAPI version is 3.1.0.** `/openapi.json` and `/docs` are excluded from
    the generated document. Root `/` is excluded too; only API routes are
    documented.
25. **`zod-to-json-schema` is a bundler shim.** `hono-openapi` depends on
    `@standard-community/standard-json`, which contains an optional dynamic
    import of `zod-to-json-schema` for Zod v3. Wrangler's bundler resolves
    dynamic imports eagerly, so `wrangler deploy` failed without the package
    installed. It is a runtime dependency only to keep the Worker bundle valid;
    Zod 4 uses its native JSON Schema conversion, so this package is not called.
    Re-check this if `hono-openapi` changes its Standard JSON dependency.

## Out of scope / known limits

- No pagination cursor beyond AniList's page numbers.
- No request-level rate limiting; Cloudflare and AniList limits apply.
- No retry on AniList 429/5xx; the client gets a 502.
- No image proxying; AniList CDN URLs are returned directly.
- No persisted cache and no background refresh.

## Change checklist

- [ ] Schema, mapper, and OpenAPI descriptions updated together.
- [ ] `bun test` passes.
- [ ] `bun run typecheck` passes.
- [ ] `/openapi.json` includes the route and `/docs` renders.
- [ ] New decisions recorded in this file.
