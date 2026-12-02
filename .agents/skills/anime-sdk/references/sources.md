# Source and version notes

Reviewed 2026-11-30. Official SDK docs and GitHub master source informed the API names and deployment analysis. The retrieved GitHub package manifest declares 1.1.0; this is not a verification of the npm latest dist-tag. Pin the installed version with the project's lockfile and inspect its declarations when applying this skill. No live SDK request or Cloudflare deployment was executed during packaging; sample code is a starting point, not a certified deployment. Provider reachability, permissions and capabilities can change.

Primary sources:
- https://anime-sdk.hexxt.dev/docs/
- https://anime-sdk.hexxt.dev/docs/api-reference/
- https://anime-sdk.hexxt.dev/docs/providers/
- https://anime-sdk.hexxt.dev/docs/providers/anilist/
- https://anime-sdk.hexxt.dev/docs/http-server/
- https://anime-sdk.hexxt.dev/docs/proxy/
- https://anime-sdk.hexxt.dev/docs/downloads/
- https://github.com/hexxt-git/anime-sdk
- https://github.com/hexxt-git/anime-sdk/blob/master/package.json
- https://github.com/hexxt-git/anime-sdk/blob/master/src/index.ts
- https://github.com/hexxt-git/anime-sdk/blob/master/src/transport/transport.ts
- https://github.com/hexxt-git/anime-sdk/blob/master/src/transport/dom.ts
- https://github.com/hexxt-git/anime-sdk/blob/master/src/transport/retry.ts
- https://github.com/hexxt-git/anime-sdk/blob/master/src/meta/MappingClient.ts
- https://github.com/hexxt-git/anime-sdk/blob/master/src/meta/BaseMetadataProvider.ts
- https://developers.cloudflare.com/workers/runtime-apis/nodejs/
- https://developers.cloudflare.com/workers/runtime-apis/nodejs/fs/
- https://developers.cloudflare.com/workers/platform/limits/
- https://agentskills.io/specification

The optimization numbers and TTLs are proposed defaults, not upstream guarantees or measured speedups. The skill is original integration guidance, not a vendored SDK or full documentation mirror.
