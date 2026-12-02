# SDK contract and provider selection

Official references: [API](https://anime-sdk.hexxt.dev/docs/api-reference/), [providers](https://anime-sdk.hexxt.dev/docs/providers/), [getting started](https://anime-sdk.hexxt.dev/docs/). Verify against installed declarations before editing. The tables summarize the reviewed documentation, not independently verified provider availability.

## Provider registry

| Export | Provider ID | Catalogue | Documented modes / capability |
|---|---|---|---|
| `AnilistMeta` | anilist | anime/manga metadata | rich details and browse |
| `MalMeta` | mal | anime/manga metadata | Jikan; top/popular/seasonal; filler information where supplied |
| `KitsuMeta` | kitsu | anime/manga metadata | basic catalogue and cross-IDs; check browse support |
| `AllmangaProvider` | allmanga | anime | sub/dub/raw |
| `AnimeParadiseProvider` | animeparadise | anime | sub, track inspection |
| `GogoanimeProvider` | gogoanime | anime | sub |
| `AnikotoProvider` | anikoto | anime | sub/dub, track inspection |
| `MegaPlayProvider` | megaplay | anime | sub/dub; AniList-native mapping |
| `GoyabuProvider` | goyabu | anime | raw, Brazilian Portuguese |
| `MangadexProvider` | mangadex | manga | chapter images |
| `WeebcentralProvider` | weebcentral | manga | chapter images |
| `MangapillProvider` | mangapill | manga | chapter images |

This is an API capability inventory, not a licensing assessment or recommendation to use any particular media source. Register only providers you have permission to use. A provider's presence in an SDK does not grant distribution rights. For discovery, choose AniList unless your existing app uses another catalogue; use `externalLinks` to surface official viewing options when available.

## IDs and typed calls

- Metadata IDs: `anilist:1`, `mal:anime:21`, `kitsu:manga:13`. The catalogue type is part of MAL/Kitsu's ID. Do not fabricate a provider ID from an AniList ID.
- Content IDs carry their own provider prefix; the rest is opaque, possibly containing `/` or `:`. Preserve exactly; if routing, split on first colon and validate the provider. Use SDK URN helpers when constructing explicit mappings.
- `search()` on metadata vs content has different return types. Content results provide a simple title; rich metadata titles are structured. Never cast one into the other.
- `IContentUnit` includes `id`, `number`, `title`; optional fields include `availableLanguages`, `thumbnailUrl`, `airDate`, `isFiller`, `isRecap`, `availableSubtitles`, `availableQualities`.
- `IMediaMetadata` can expose title, cover/banner, description, counts, year, status, score (0–100), relations, recommendations, characters, staff, external links and `streamingEpisodes`. All enrichments are provider-dependent. Absence of a count is not zero; do not confuse metadata episode listings with playable inventory.

## Mapping

Use `new MappingClient(http, { cache })` and inject it with `{ mappingClient }` into metadata providers. `resolveProviderMediaId(metadata, provider, options)` returns a mapping record or null; its `rawMediaId` is not a public URN. Prefer `meta.fetchContentUnits` rather than manually building IDs. The SDK uses native matches, external mapping services and title matching behind its cache. A fuzzy match is not a guarantee of identity; verify title/year/format/season and show uncertain matches for review.

```ts
import type { BaseMetadataProvider, BaseProvider } from 'anime-sdk';

// Both provider instances are injected from the application's approved registry.
export async function listUnits(meta: BaseMetadataProvider, provider: BaseProvider,
  id: string, signal: AbortSignal) {
  return meta.fetchContentUnits(id, provider, { signal, strictEpisodeMatching: true });
}
```

## Playback contract (authorized sources only)

`resolveStream` returns either a video result with `streams` or a manga result with `pages`. Video candidates have `sourceUrl`, `isHLS`, `quality`, optional `language`, `headers`, `subtitles`. Manga pages have `imageUrls` and optional headers. Retain candidate ordering unless product requirements justify a different selection. Do not persist expiring URLs or forward private credentials to the browser.

For an existing authorized provider and metadata ID, the SDK can handle episode matching directly:

```ts
import type { BaseMetadataProvider, BaseProvider, ContentLanguage } from 'anime-sdk';
export async function resolveSelected(meta: BaseMetadataProvider, provider: BaseProvider,
  mediaId: string, episode: number, language: ContentLanguage, signal: AbortSignal) {
  if (!Number.isFinite(episode) || episode <= 0) throw new Error('Invalid episode');
  const result = await meta.resolveStream(mediaId, episode, provider, language, {
    signal, strictEpisodeMatching: true,
  });
  if (result.type !== 'video' || !result.streams.length) throw new Error('No video available');
  // An unspecified language is unknown, not proof of dub/sub.
  return result.streams.filter(s => s.language === undefined || s.language === language);
}
```

If a strict language guarantee is required, reject unknown language too, or ask users to confirm; a nonempty array is not proof of playable content. `supportsUnitTracks` is a capability flag; testing only for method presence can be wrong because base classes expose the method. Use `episodeAbsoluteMatching` (`auto`, `always`, `never`) only when the installed SDK supports it and season fixtures establish the intended behavior. Never guess episode offsets.

Standalone extractors, DOM registry, HLS utilities and download functions exist. Use the official API page for signatures when genuinely needed; do not implement custom extraction or access-control circumvention. Downloads belong on a permitted Node/Bun job with appropriate rights and disk/process limits.
