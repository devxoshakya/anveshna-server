# anveshna-server

Read-only REST API for the Anveshna anime UI. It combines AniList metadata with
Anikoto and MegaPlay streaming sources, plus a small MAL enrichment for scores
and artwork.

The service runs TypeScript directly on Bun in Docker (no build step and no
Cloudflare Workers).

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/home` | Trending, popular, top rated, top airing, upcoming in one request |
| GET | `/api/trending` | Seasonal trending page |
| GET | `/api/search` | Search and filtered listings |
| GET | `/api/anime/:id` | Full detail page payload in one response |
| GET | `/api/anime/:id/episodes?provider=...` | Episode list for one provider |
| GET | `/api/anime/:id/episodes/:ep/streams?provider=...` | Stream sources from one provider |
| GET | `/api/proxy/hls` | Rewrites an upstream HLS playlist through this API |
| GET | `/api/proxy/subtitle` | Fetches SRT/VTT and returns WEBVTT |
| GET | `/api/proxy/segment` | Passes HLS segments, keys and init maps through raw |
| GET | `/api/proxy/video` | Range-aware MP4 proxy |

List responses use `{ data, pagination }`; detail, episodes and streams use
`{ data }`; errors use `{ error: { code, message } }`. See `/docs` for the
interactive reference and `/openapi.json` for the OpenAPI document. `/health`
returns `{ "status": "ok" }` for container health checks.

Examples:

```sh
curl "http://localhost:3000/api/home?perPage=24"
curl "http://localhost:3000/api/trending?page=1&perPage=21&season=FALL&year=2026"
curl "http://localhost:3000/api/search?q=frieren&genres=Adventure,Fantasy&sort=SCORE_DESC"
curl "http://localhost:3000/api/anime/154587"
curl "http://localhost:3000/api/anime/154587/episodes?provider=anikoto"
curl "http://localhost:3000/api/anime/154587/episodes?provider=megaplay"
curl "http://localhost:3000/api/anime/154587/episodes/1/streams?type=sub&provider=anikoto"
curl "http://localhost:3000/api/anime/154587/episodes/1/streams?type=sub&provider=megaplay"
curl "http://localhost:3000/api/anime/154587/episodes/1/streams?type=sub&provider=all"
```

## Observability

- `GET /metrics` serves Prometheus text exposition from one shared registry.
  Set `METRICS_TOKEN` in production and scrape it with
  `Authorization: Bearer <token>`. Without a token the endpoint returns `404`
  in production; `METRICS_ENABLED=0` disables it everywhere. `/metrics` and
  `/health` are excluded from request analytics and access logs.
- Logs are structured Pino JSON on stdout/stderr for Grafana Alloy and Loki.
  `LOG_LEVEL` controls verbosity; development may pretty-print, production never
  does. No Loki client runs in the application.
- Docker logs are rotated at 10 MB x 3 files in Compose and the CI deploy.
- Grafana Alloy runs as an independent service on the application host and
  forwards only the `anveshna-api` container's logs to centralized Loki on the
  A1 host. It does not scrape metrics or remote-write to Prometheus.
- The complete metric contract, PromQL cookbook, log schema, redaction rules,
  overhead measurements and a generated exposition sample are in
  [`monitoring/metrics.md`](monitoring/metrics.md) and
  [`monitoring/metrics-sample.txt`](monitoring/metrics-sample.txt).
- Deployment, private-network rules, Prometheus scrape integration, Grafana
  data source, verification and rollback are in
  [`monitoring/DEPLOYMENT.md`](monitoring/DEPLOYMENT.md); common failures are in
  [`monitoring/TROUBLESHOOTING.md`](monitoring/TROUBLESHOOTING.md).

## Development

```sh
bun install
bun run dev        # Bun --watch on src/server.ts, http://localhost:3000
bun test           # tests in tests/
bun run typecheck
bun run start      # runs src/server.ts directly
```

Copy `.env.example` to `.env` and set `REDIS_URL` to the private Redis on the
Ampere VM. Bun loads `.env` for local runs; Docker Compose passes the same file
to the container.

For local development, start the throwaway Redis (no persistence, loopback
only) and point the app at it:

```sh
docker compose -f docker-compose.redis.yml up -d
REDIS_URL=redis://127.0.0.1:6379 bun run dev
docker compose -f docker-compose.redis.yml down
```

## Docker

```sh
docker build -t anveshna-server:latest .
docker compose up -d
```

Or build and run the image directly:

```sh
docker build -t anveshna-server .
docker run --rm -p 3000:3000 \
  -e PUBLIC_BASE_URL=http://localhost:3000 \
  anveshna-server
```

For the API image published to GHCR, set `ANVESHNA_IMAGE` and use Compose:

```sh
ANVESHNA_IMAGE=ghcr.io/OWNER/REPOSITORY:TAG docker compose up -d
```

### GitHub CI/CD to an Oracle VM

The workflow at `.github/workflows/ci-cd.yml` runs tests and builds/pushes the
`linux/amd64` image to GHCR in parallel, then deploys the commit-tagged image
over SSH from the `main` branch using `docker run`. Keep the VM's `.env` on the
VM and configure it separately; the deployment does not require the Compose
plugin on the VM.

Configure these repository secrets:

| Secret | Purpose |
| --- | --- |
| `ORACLE_VM_HOST` | VM public hostname or IP only (no `user@` or scheme) |
| `ORACLE_VM_USER` | SSH user with Docker access |
| `ORACLE_VM_SSH_KEY` | Private deploy key; add its public key to the VM |
| `ORACLE_VM_KNOWN_HOSTS` | Complete non-comment key lines from `ssh-keyscan -H <host>` |

The workflow deploys to `/home/ubuntu/api`, so set `ORACLE_VM_USER` to `ubuntu`.
Install Docker Engine on the VM and ensure `ubuntu` can run Docker and write to
that directory. Place a configured `.env` there before the first deployment.
Ensure the GHCR package grants this repository's workflow permission to pull
it. Host-key entries are rebound to `ORACLE_VM_HOST` by the workflow, so use
the same plain host value for both the secret and key scan.

Environment variables:

| Name | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port inside the container |
| `HOST` | `0.0.0.0` | Bind address |
| `PUBLIC_BASE_URL` | request origin | Public URL used when building HLS/subtitle/video proxy URLs |
| `REDIS_URL` | — | Private Redis URL; without it responses are not cached (local tests/dev) |
| `REDIS_COMMAND_TIMEOUT_MS` | `1000` | Per-command deadline (connection timeout is separate) |
| `REDIS_CONNECT_TIMEOUT_MS` | `1000` | Initial connect deadline |
| `REDIS_MAX_RETRIES` | `5` | Reconnect attempts before giving up |
| `CACHE_MAX_PAYLOAD_BYTES` | `1048576` | Skip Redis writes larger than this |
| `CACHE_TTL_HOME` | `1800` | Home response cache TTL (seconds) |
| `CACHE_TTL_TRENDING` | `1800` | Trending response cache TTL (seconds) |
| `CACHE_TTL_SEARCH` | `600` | Search response cache TTL (seconds) |
| `CACHE_TTL_DETAIL` | `86400` | Detail response cache TTL (seconds); shortened to the next airing episode |
| `CACHE_TTL_MAPPING` | `604800` | Provider mapping / TMDB show cache (seconds) |
| `CACHE_TTL_EPISODES` | `3600` | Ongoing episode list cache (seconds); an airing show only keeps it until its next episode |
| `CACHE_TTL_EPISODES_COMPLETED` | `2592000` | Completed episode list cache (seconds) |
| `CACHE_TTL_STREAM` | `300` | Resolved stream cache (seconds) |
| `CACHE_TTL_TRANSIENT` | `90` | Negative/transient cache (seconds) |
| `UPSTREAM_CONCURRENCY` | `6` | Global provider/upstream slots |
| `UPSTREAM_QUEUE_MAX` | `100` | Max waiting provider calls before 503 |
| `UPSTREAM_QUEUE_WAIT_MS` | `5000` | Max wait for a provider slot |
| `STREAM_CONCURRENCY` | `16` | Concurrent media proxy streams |
| `RATE_LIMIT_BROWSE_PER_MIN` | `300` | Per-client home/trending/search limit |
| `RATE_LIMIT_ANIME_PER_MIN` | `120` | Per-client anime/episode/stream limit |
| `RATE_LIMIT_PROXY_PER_MIN` | `1200` | Per-client media proxy limit |
| `TRUST_PROXY` | unset | `1` trusts `X-Forwarded-For` from a configured proxy |
| `TRUSTED_PROXY_IPS` | empty | Peer IPs (or `172.18.*` prefixes) allowed to set client IP |
| `PROXY_DNS_GUARD` | on in prod | Resolve proxy targets and reject private answers |
| `API_MEMORY_LIMIT` | `384m` | Compose memory limit for the API container |
| `MAL_SCRAPE_DELAY_MS` | `700` | Delay between MAL requests |
| `TMDB_API_KEY` | empty | Optional TMDB v3 key for episode descriptions and high-resolution thumbnails |
| `LOG_LEVEL` | `info` | Pino level; use `debug` only for temporary provider tracing |
| `LOG_PRETTY` | unset | `0` forces JSON; production always emits JSON unless explicitly forced |
| `METRICS_ENABLED` | `1` | `0` disables `/metrics` everywhere |
| `METRICS_TOKEN` | empty | Bearer token required by `/metrics` in production; without it the route is hidden |

`LOKI_URL`, `DEPLOYMENT_ENV` and `INSTANCE_NAME` belong to the Alloy
configuration in `monitoring/alloy/.env`, not the application container.

Episode lists are always built from MegaPlay's AniList/MAL episode range and
enriched with MAL/TMDB metadata (title, description, release date, thumbnail,
filler/recap) plus MegaPlay sub/dub availability. The `provider` query selects
which extra Anikoto availability to merge (`megaplay` by default).
The episode list only contains episodes that have aired: future-dated episodes
are omitted, and an episode airing today is omitted until TMDB has a thumbnail
and a real title for it (`summary.totalEpisodes` still reports the published
total, so it can be larger than `episodes.length` while a show is airing).

Episode `aired` values are always ISO 8601 (`YYYY-MM-DD`), whether they came
from TMDB or the MAL fallback. TMDB rate limits, gateway errors and dropped
connections are retried; only a real 404 is remembered as "no metadata". If an
episode lookup still fails, the response is served with a 30-second
`Cache-Control` and cached for 30 seconds instead of an hour, so the missing
thumbnail or description heals once TMDB recovers.

Stream responses include AniSkip intro/outro skip times. Episode and stream
requests accept `provider=anikoto`, `provider=megaplay`, or `provider=all`.
Request each independently (and in parallel from the client) to avoid waiting on
slower providers; `provider=all` remains available when a combined result is
needed. Without `TMDB_API_KEY`, episode titles, dates and thumbnails fall back to
MAL and AniList `streamingEpisodes`.

## How it fits together

```
routes -> controllers -> services -> AniList / Anikoto / MegaPlay / MAL
                |             |
              mappers      providers + proxy
                |
             schemas
```

- `/api/home`, `/api/trending` and `/api/search` keep the original page contract.
- `/api/anime/:id` requests AniList relations, characters/voice actors,
  recommendations, tags, studios, external links, rankings, trailer and next
  airing data, then adds the MAL score and picture gallery.
- `/api/anime/:id/episodes?provider=...` always builds the list from MegaPlay's
  episode range and enriches it from MAL/TMDB (title, description, release date,
  thumbnail, filler/recap) with MegaPlay sub/dub availability. Anikoto
  availability is merged for the selected provider; its server list is opt-in
  with `probe=true` (the default).
- `/api/anime/:id/episodes/:ep/streams?provider=...` resolves one provider per
  request and returns its successful sources plus per-server failures, along
  with AniSkip intro/outro skip times for the episode.
- The HLS proxy rewrites variants, audio renditions and subtitles through this
  API, while segments, keys and init maps use a separate binary pass-through
  route. This keeps the browser from hitting CORS/Referer issues without
  corrupting binary resources.
- The proxy routes reject non-HTTP schemes and obvious private-network targets.

Detailed architecture notes and the decision log are in
[AGENTS.md](./AGENTS.md).
