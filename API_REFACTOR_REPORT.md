# API Refactor Report — Optimized Payloads, GraphQL and Redis

Branch: `refactor/optimized-api-architecture`
Date: 2026-12-09
Base: `main` (`0a2f6b0`, already up to date when the branch was created)

## 1. Final contracts

### `GET /api/home`

No query parameters. Returns six top-airing and six upcoming anime:

```json
{ "data": { "topAiring": [], "upcoming": [] } }
```

- `topAiring`: `id`, `title {english, romaji, userPreferred}`, `image`, `cover`,
  `color`, `format`, `status`, `year`, `totalEpisodes`, `currentEpisode`,
  `rating`, `description`, `genres`, `duration`.
- `upcoming`: `id`, `title`, `image`, `color`, `format`, `status`, `year`,
  `totalEpisodes`, `rating`, `season`, `startDate {year, month, day}`.
- Each shelf is cached and refreshed independently. A cache hit on one shelf
  never calls AniList for it.

### `GET /api/trending?view=compact|expanded`

- `compact` (9 fields): `id`, `title`, `image`, `color`, `format`, `status`,
  `year`, `totalEpisodes`, `rating`. Default `perPage=24`.
- `expanded` (15 fields): compact plus `cover`, `currentEpisode`, `description`,
  `genres`, `duration`, `season`. Default `perPage=21`, and the default view.
- `season`/`year` still default to the current UTC season/year; sorting stays
  `TRENDING_DESC`.
- Compact and expanded use separate GraphQL queries and separate cache entries.

### `GET /api/popular`, `GET /api/top-rated`

Same 9-field compact projection, `page`/`perPage` (default 24), independent
pagination from AniList `pageInfo`. Popular sorts `POPULARITY_DESC`; top rated
sorts `SCORE_DESC`.

### `GET /api/anime/:id`

Exactly 24 top-level fields:

`id`, `malId`, `title`, `image`, `cover`, `description`, `genres`, `format`,
`status`, `rating`, `totalEpisodes`, `currentEpisode`, `duration`, `season`,
`year`, `startDate`, `endDate`, `countryOfOrigin`, `isAdult`, `studios`
(`{name}` only), `trailer` (`{id}` only), `siteUrl`, `relations`,
`recommendations`.

- Relations keep only `PREQUEL` and `SEQUEL`, with media fields `id`, `title`,
  `image`, `cover`, `format`, `year`.
- Recommendations keep the `rating` wrapper and 9-field compact media.
- Detail TTL is unchanged (24h default).

### Unchanged

- `/api/search` keeps the legacy flat object and filters; it has no projection
  parameter.
- Episodes, streams, proxies, `AnimeSummary` in episode/stream responses, error
  envelopes and OpenAPI/docs wiring are unchanged.

### Removed from the detail payload

`alId`, `type`, `coverImage`, `releaseDate`, `episodes`, `score`, `popularity`,
`bannerImage`, `source`, `favourites`, `synonyms`, `tags`, `characters`,
`externalLinks`, `streamingEpisodes`, `rankings`, `nextAiringEpisode`, `mal`
(score/scoredBy/pictures), plus the old list aliases. `/api/home` no longer
returns `trending`, `popular`, `topRated` or `pagination`; trending/popular/top
rated no longer return the flat 30-field object.

## 2. GraphQL changes

| Operation | Selection |
| --- | --- |
| `TopAiring` | 14 top-airing fields, `status: RELEASING`, popularity sort, 6 items |
| `Upcoming` | 11 upcoming fields, next-season filter, popularity sort, 6 items |
| `TrendingCompact` | `CompactMedia` fragment (9 response fields + `startDate.year`) |
| `TrendingExpanded` | `ExpandedMedia` fragment (`CompactMedia` + 6 fields) |
| `Popular` | `CompactMedia` fragment, `POPULARITY_DESC` |
| `TopRated` | `CompactMedia` fragment, `SCORE_DESC` |
| `MediaDetail` | only the 24 detail fields + relation/recommendation selections |
| `MediaPage` | unchanged, used by search only |
| `MediaBasic` | unchanged, used by episodes/streams |

- `CompactMedia` and `ExpandedMedia` are shared fragments; no endpoint fetches
  expanded data and trims it.
- The detail query no longer selects tags, characters, voice actors, external
  links, streaming episodes, rankings or `airingAt`/`timeUntilAiring`.
- The extra `MediaMalId` query was removed. Detail is one AniList request per
  miss instead of two plus a MAL scrape.
- Unset variables are still omitted, not sent as `null` (search behavior is
  unchanged).

## 3. Redis caching

Centralized in `src/lib/cache.ts`:

| Dataset | TTL (s) | Constant |
| --- | ---: | --- |
| Top airing | 21,600 | `CACHE_TTL_TOP_AIRING` |
| Upcoming | 259,200 | `CACHE_TTL_UPCOMING` |
| Trending compact | 43,200 | `CACHE_TTL_TRENDING_COMPACT` |
| Trending expanded | 43,200 | `CACHE_TTL_TRENDING_EXPANDED` |
| Popular | 604,800 | `CACHE_TTL_POPULAR` |
| Top rated | 604,800 | `CACHE_TTL_TOP_RATED` |
| Anime detail | existing (`CACHE_TTL_DETAIL`, default 86,400) | `CACHE_TTL_DETAIL` |

All values remain environment-overridable, and existing downward TTL jitter is
preserved.

Keys passed to the cache are versioned `v2:` keys. The Redis store already adds
the `anveshna:v2:` namespace, so the actual stored keys are:

```text
anveshna:v2:home:top-airing:6
anveshna:v2:home:upcoming:6:{season}:{year}
anveshna:v2:trending:compact:{season}:{year}:{page}:{perPage}
anveshna:v2:trending:expanded:{season}:{year}:{page}:{perPage}
anveshna:v2:popular:{page}:{perPage}
anveshna:v2:top-rated:{page}:{perPage}
anveshna:v2:anime:{id}
```

- Cached values are the mapped DTOs, not upstream AniList payloads, so a hit
  requires no mapping and no upstream call.
- Existing same-key request deduplication, the bounded in-flight map, the
  Redis-failure breaker and the controlled `503 CACHE_UNAVAILABLE` behavior are
  reused unchanged.
- Search and episode/stream keys are unchanged.

## 4. Zod and OpenAPI

- `src/schemas/anime.ts` now defines `TitleSchema`, `CompactAnimeSchema`,
  `ExpandedAnimeSchema`, `TopAiringAnimeSchema`, `UpcomingAnimeSchema`,
  pagination and list response schemas. Types are inferred from Zod.
- `src/schemas/detail.ts` defines the 24-field `AnimeDetailSchema`,
  `RelationMediaSchema` and `RecommendationSchema`; `AnimeSummarySchema`
  remains for episodes/streams.
- `src/schemas/params.ts` gains `view` and `listingQuerySchema`; `perPage` for
  trending is resolved per view in the controller.
- `/openapi.json` includes `/api/popular` and `/api/top-rated`; `/docs`
  regenerates automatically.

## 5. Observability

Preserved: request metrics by route template, access/error logs, provider
latency/outcome, Redis cache hit/miss/write metrics, response-size histograms,
`/metrics` auth and Loki log labels.

Added: `anveshna_cache_refresh_total{dataset}` with the fixed label set
`home_top_airing`, `home_upcoming`, `trending_compact`, `trending_expanded`,
`popular`, `top_rated`, `anime_detail`. It counts loaders that actually
refreshed a dataset and adds no per-key cardinality. `monitoring/metrics.md`
lists the new metric and the renamed AniList operations; the retired
`detail_id_lookup_failed` reason was removed. That directory is gitignored in
this repository, so the doc edit is deployment-local.

## 6. Measurements

Method: live AniList on 2026-12-09, `CACHE_DISABLED=1`, one cold sample per
route, byte counts are `JSON.stringify(...).length` / response text length
(UTF-8, before gzip). The "before" side ran from a clean `main` worktree.

### Client payload

| Endpoint | Before | After | Change |
| --- | ---: | ---: | ---: |
| `/api/home` | 137,393 B (5 shelves, 120 items) | 11,042 B (2 shelves, 12 items) | −92% total; −20% per item |
| `/api/trending` expanded | 32,222 B (21 items) | 23,378 B (21 items) | −27% |
| `/api/trending?view=compact` | — | 9,389 B (24 items) | 391 B/item vs 1,534 B/item (−75%) |
| `/api/anime/:id` | 47,237 B (without MAL) | 6,264 B | −87% |

### Upstream GraphQL payload

| Query | Before | After | Change |
| --- | ---: | ---: | ---: |
| Home | 150,346 B | 12,083 B (`TopAiring` 9,126 + `Upcoming` 2,957) | −92% total; −20% per item |
| Trending | 36,677 B (21 items, 1,747 B/item) | compact 10,791 B (24 items, 450 B/item); expanded 25,431 B (21 items, 1,211 B/item) | −74% compact, −31% expanded per item |
| Detail | 54,907 B | 10,336 B | −81% |

### Redis storage

Cached DTO sizes are the response body minus the small envelope:

| Entry | Bytes |
| --- | ---: |
| Home (two entries combined) | ~11,000 |
| Trending compact | ~9,300 |
| Trending expanded | ~23,300 |
| Popular | ~7,700 |
| Top rated | ~8,100 |
| Anime detail | ~6,200 |

The old cached values were the full flat list/detail payloads: home ~137 KB,
trending ~32 KB, detail ~47 KB (plus MAL data when present). Each new entry is
one to two orders of magnitude smaller.

### Cold latency (single sample, cache disabled)

| Route | Before | After |
| --- | ---: | ---: |
| `/api/home` | 1,370 ms | 323 ms |
| `/api/trending` | 650 ms | 737 ms expanded / 804 ms compact |
| `/api/anime/:id` | 3,849 ms | 628 ms |

Latency is network-sensitive and these are single samples. The detail gain is
structural: one AniList query instead of a small `idMal` query, the full detail
query and a serialized MAL scrape. Home does two small queries instead of one
large aliased query but returns 12 items instead of 120.

## 7. Tests and verification

- `bun test`: 215 pass, 0 fail (32 files).
- `bun run typecheck`: clean.
- `bun src/server.ts`: `/health` returns 200; `/openapi.json` contains
  `/api/popular` and `/api/top-rated`.
- New/updated tests cover: home shelf contract and independent deps, compact vs
  expanded trending fetchers and projections, popular/top-rated contracts,
  actual pagination, GraphQL selection differences, detail relation filtering
  and 24-field shape, cache TTL constants, cache refresh metric, query schemas,
  route validation and error paths.
- Episode/stream controller, mapper and provider tests were kept green without
  changing their payloads.

## 8. Trade-offs and known limits

- Removing the early `idMal` query means detail no longer starts the MAL scrape
  in parallel; MAL is not called by detail at all now. If detail needs MAL score
  or artwork again, that is a new field contract, not a free addition.
- The detail contract intentionally drops characters, tags, external links,
  rankings, streaming episodes and next-airing data. Reintroducing any of them
  means updating the Zod schema, mapper and GraphQL selection together.
- `view` defaults to `expanded`, so callers that omit it get 15 fields rather
  than the previous 30-field flat object. That is the requested projection.
- Popular/top-rated browser `Cache-Control` is 7 days, matching their Redis
  TTL. Deployments that need faster client refresh should align the header.
- Search still uses the full `MediaFields` selection; it was explicitly out of
  scope for projections.
