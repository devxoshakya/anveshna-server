# anveshna-server

Read-only REST API for the Anveshna anime UI, backed by the public AniList
GraphQL API.

## Setup

```sh
bun install
bun run dev
```

```sh
bun test
bun run typecheck
bun run deploy
```

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/home` | Trending, popular, top rated, top airing, upcoming in one request |
| GET | `/api/trending` | Seasonal trending page |
| GET | `/api/search` | Search and filtered listings |

```sh
curl "http://localhost:8787/api/home?perPage=24"
curl "http://localhost:8787/api/trending?page=1&perPage=21&season=FALL&year=2026"
curl "http://localhost:8787/api/search?q=frieren&genres=Adventure,Fantasy&sort=SCORE_DESC"
```

List responses use `{ data, pagination }`; errors use
`{ error: { code, message } }`. See `/docs` for the interactive reference and
`/openapi.json` for the OpenAPI document.

The home feed makes one aliased AniList GraphQL request for all five shelves.
Unset filters are omitted from GraphQL variables because AniList treats explicit
`null` as a filter.

Architecture and the full decision log are in [AGENTS.md](./AGENTS.md).
