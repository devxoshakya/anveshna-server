# Validation and troubleshooting

## Checks before claiming success

- Confirm `npm ls anime-sdk` (or equivalent), inspect exported declarations, run project typecheck/lint/build. Review the installed package rather than assuming GitHub master equals npm.
- Test app adapter with deterministic local inputs for invalid IDs, empty results, fractional episodes, cancellation, language mismatch, cache miss/hit/expiry, and failure handling. Such tests do not establish upstream provider operation.
- With permission, run [smoke.mjs](../scripts/smoke.mjs) from a project that has the SDK installed (copy script into that project's root or scripts directory). It only requests public AniList metadata; it does not test media playback. Avoid live checks in every CI job; run controlled staging smoke tests.
- For an approved content provider, separately verify selected title identity, episode number, result discriminant, language and provider-defined playback in a permitted environment. Do not probe a full catalogue.
- Workers: dry-run + local runtime + staging smoke as described in [cloudflare-workers.md](cloudflare-workers.md). Check both cache-hit and cache-miss paths. A Node smoke test is not a Worker smoke test.

| Symptom | Next action |
|---|---|
| package import fails | check export map, runtime and bundle; no guessed private imports |
| child_process / curl error | explicitly use FetchTransport; move unsupported process work to Node |
| DOMParser missing | inspect installed DOM module/linkedom behavior, test parser; use trusted Node origin if needed |
| 429 | honor Retry-After, reduce concurrency, cache public data; no access-control evasion |
| 401/403 | check permissions/configuration, stop rather than circumvent |
| wrong episode or title | compare URN, catalogue, year, season, episode number; use strict matching and verify mapping |
| unsupported tracks | check supportsUnitTracks; use actual authorized resolved response if playback requested |
| stale signed URL | disable stream caching or use verified short expiry; re-resolve on authorized playback request |
| fetch timeout | check deadline, network, upstream; cancel or return clear temporary-unavailable error |
| Worker resource limit | measure subrequests/CPU, reduce fan-out/cache metadata, offload supported authorized work |

Return a brief report of version, runtime, operations tested, test command and result, known limits, and changes. Never fabricate test outcomes or live availability.
