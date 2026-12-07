import { CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { measureStreamResolution } from "../lib/metrics";
import { mapAnimeSummary } from "../mappers/detail";
import {
  getAnikotoEmbedUrl,
  getAnikotoEpisodes,
  getAnikotoServers,
  type AnikotoStream,
} from "../providers/anikoto";
import { getSkipTimes } from "../providers/aniskip";
import {
  getSiteIds,
  type ProviderName,
  type SiteIds,
} from "../providers/mapper";
import { getMegaPlayStream, type MegaPlayStream } from "../providers/megaplay";
import type {
  ProviderResult,
  StreamFailure,
  StreamSource,
  StreamResponse,
} from "../schemas/streams";
import { fetchMediaBasic } from "./anilist";
import { proxyHlsUrl, proxySubtitleUrl } from "./proxy";

type AudioType = "sub" | "dub" | "raw";

type ProviderResolution = {
  provider: ProviderName;
  sources: StreamSource[];
  failures: StreamFailure[];
  error: string | null;
};

export type StreamOptions = {
  type: "sub" | "dub" | "raw" | "all";
  provider: ProviderName | "all";
  baseUrl: string;
};

export type StreamDeps = {
  fetchMediaBasic: typeof fetchMediaBasic;
  getSiteIds: typeof getSiteIds;
  getAnikotoEpisodes: typeof getAnikotoEpisodes;
  getAnikotoServers: typeof getAnikotoServers;
  getAnikotoEmbedUrl: typeof getAnikotoEmbedUrl;
  getMegaPlayStream: typeof getMegaPlayStream;
  getSkipTimes: typeof getSkipTimes;
};

const defaultDeps: StreamDeps = {
  fetchMediaBasic,
  getSiteIds,
  getAnikotoEpisodes,
  getAnikotoServers,
  getAnikotoEmbedUrl,
  getMegaPlayStream,
  getSkipTimes,
};

/**
 * Anikoto server resolution fans out over its server list. Each embed takes
 * 2-3s and a sub+dub list can hold a dozen servers, so 6 workers keep a cold
 * resolve near 5s instead of 8s without tripping the provider's rate limits.
 */
const ANIKOTO_SERVER_CONCURRENCY = 6;

function isTypeMatch(serverType: AudioType, requested: StreamOptions["type"]) {
  return requested === "all" || serverType === requested;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

function subtitlesFor(
  baseUrl: string,
  referer: string | null,
  tracks: Array<{ lang: string; url: string; default?: boolean }> | undefined,
) {
  return (tracks ?? []).map((track) => ({
    lang: track.lang,
    label: track.lang,
    url: track.url,
    proxyUrl: proxySubtitleUrl(baseUrl, track.url, referer),
    default: Boolean(track.default),
  }));
}

function anikotoSource(
  baseUrl: string,
  serverName: string,
  serverType: AudioType,
  stream: AnikotoStream,
  availableServers: string[],
): StreamSource {
  const referer = stream.referer ?? null;
  const playbackMode = stream.m3u8 ? "hls" : "iframe";

  return {
    provider: "anikoto",
    server: serverName,
    type: serverType,
    playbackMode,
    embedUrl: stream.embedUrl ?? null,
    m3u8: stream.m3u8 ?? null,
    hlsProxyUrl: stream.m3u8
      ? proxyHlsUrl(baseUrl, stream.m3u8, referer)
      : null,
    mp4: null,
    mp4ProxyUrl: null,
    referer,
    subtitles: subtitlesFor(baseUrl, referer, stream.subtitles),
    audioTracks: [],
    qualities: [],
    availableServers,
    note: stream.m3u8
      ? null
      : "No m3u8 extracted; use embedUrl in an iframe.",
  };
}

function megaplaySource(
  baseUrl: string,
  type: AudioType,
  stream: MegaPlayStream,
): StreamSource {
  const referer = stream.referer ?? null;
  const playbackMode = stream.m3u8 ? "hls" : "iframe";

  return {
    provider: "megaplay",
    server: stream.serverName || "MegaPlay Direct",
    type,
    playbackMode,
    embedUrl: stream.embedUrl ?? null,
    m3u8: stream.m3u8 ?? null,
    hlsProxyUrl: stream.m3u8
      ? proxyHlsUrl(baseUrl, stream.m3u8, referer)
      : null,
    mp4: null,
    mp4ProxyUrl: null,
    referer,
    subtitles: subtitlesFor(baseUrl, referer, stream.subtitles),
    audioTracks: [],
    qualities: [],
    availableServers: ["MegaPlay Direct"],
    note: stream.m3u8
      ? null
      : "No m3u8 extracted; use embedUrl in an iframe.",
  };
}

async function resolveAnikoto(
  siteIds: SiteIds | null,
  episode: number,
  options: StreamOptions,
  deps: StreamDeps,
): Promise<ProviderResolution> {
  const slug = siteIds?.siteIds.anikoto;
  if (!slug) {
    return {
      provider: "anikoto",
      sources: [],
      failures: [],
      error: "Not indexed on Anikoto.",
    };
  }

  const episodes = await deps.getAnikotoEpisodes(slug).catch(() => []);
  const match = episodes.find(
    (item) => Math.abs(item.num - episode) < 0.001,
  );
  if (!match) {
    return {
      provider: "anikoto",
      sources: [],
      failures: [],
      error: `Episode ${episode} is not available on Anikoto.`,
    };
  }

  const servers = await deps.getAnikotoServers(match.id).catch(() => []);
  const filtered = servers.filter((server) =>
    isTypeMatch(server.type, options.type),
  );

  if (!filtered.length) {
    return {
      provider: "anikoto",
      sources: [],
      failures: [],
      error: `No ${options.type} servers found on Anikoto for episode ${episode}.`,
    };
  }

  const availableServers = filtered.map((server) => server.name);
  const results = await mapLimit(
    filtered,
    ANIKOTO_SERVER_CONCURRENCY,
    async (server) => {
      try {
        const stream = await deps.getAnikotoEmbedUrl(server.sourceId);
        if (!stream) {
          return {
            source: null,
            failure: {
              provider: "anikoto" as const,
              server: server.name,
              error: "Stream resolver returned no source.",
            },
          };
        }
        return {
          source: anikotoSource(
            options.baseUrl,
            server.name,
            server.type,
            stream,
            availableServers,
          ),
          failure: null,
        };
      } catch (error) {
        return {
          source: null,
          failure: {
            provider: "anikoto" as const,
            server: server.name,
            error: error instanceof Error ? error.message : String(error),
          },
        };
      }
    },
  );

  return {
    provider: "anikoto",
    sources: results.flatMap((result) => (result.source ? [result.source] : [])),
    failures: results.flatMap((result) =>
      result.failure ? [result.failure] : [],
    ),
    error: results.some((result) => result.source)
      ? null
      : "All Anikoto servers failed to resolve.",
  };
}

async function resolveMegaplay(
  malId: number | null,
  anilistId: number,
  episode: number,
  options: StreamOptions,
  deps: StreamDeps,
): Promise<ProviderResolution> {
  if (!Number.isInteger(episode) || episode < 1) {
    return {
      provider: "megaplay",
      sources: [],
      failures: [],
      error: "MegaPlay only supports whole episode numbers.",
    };
  }

  const types: AudioType[] =
    options.type === "all" ? ["sub", "dub", "raw"] : [options.type];

  const results = await Promise.all(
    types.map(async (type) => {
      try {
        const stream = await deps.getMegaPlayStream(
          malId,
          anilistId,
          episode,
          type,
        );
        if (!stream) {
          return {
            source: null,
            failure: {
              provider: "megaplay" as const,
              server: "MegaPlay Direct",
              error: `No ${type} stream resolved.`,
            },
          };
        }
        return {
          source: megaplaySource(options.baseUrl, type, stream),
          failure: null,
        };
      } catch (error) {
        return {
          source: null,
          failure: {
            provider: "megaplay" as const,
            server: "MegaPlay Direct",
            error: error instanceof Error ? error.message : String(error),
          },
        };
      }
    }),
  );

  return {
    provider: "megaplay",
    sources: results.flatMap((result) => (result.source ? [result.source] : [])),
    failures: results.flatMap((result) =>
      result.failure ? [result.failure] : [],
    ),
    error: results.some((result) => result.source)
      ? null
      : "MegaPlay did not resolve a stream.",
  };
}

export async function getEpisodeStreams(
  anilistId: number,
  episode: number,
  options: StreamOptions,
  deps: StreamDeps = defaultDeps,
): Promise<StreamResponse["data"]> {
  return responseCache.getOrSet(
    cacheKey(`streams:${anilistId}:${episode}`, {
      type: options.type,
      provider: options.provider,
      baseUrl: options.baseUrl,
    }),
    CACHE_TTL.streams,
    () => loadEpisodeStreams(anilistId, episode, options, deps),
  );
}

async function loadEpisodeStreams(
  anilistId: number,
  episode: number,
  options: StreamOptions,
  deps: StreamDeps,
): Promise<StreamResponse["data"]> {
  const requested: ProviderName[] =
    options.provider === "all"
      ? ["anikoto", "megaplay"]
      : [options.provider];

  // Anikoto resolves streams from the media payload as well as its slug, but
  // neither read depends on the other, so the AniList media fetch and the
  // title mapping run together instead of one after the other. MegaPlay only
  // needs the idMal the media payload already carries, so it never maps.
  const wantsSiteIds = requested.includes("anikoto");

  const [media, siteIds] = await Promise.all([
    deps.fetchMediaBasic(anilistId),
    wantsSiteIds
      ? deps
          .getSiteIds(
            anilistId,
            options.provider === "all" ? undefined : options.provider,
          )
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const malId = media.idMal ?? siteIds?.malId ?? null;

  const [resolutions, skip] = await Promise.all([
    Promise.all(
      requested.map((provider) =>
        measureStreamResolution(provider, options.type, () => {
          if (provider === "anikoto") {
            return resolveAnikoto(siteIds, episode, options, deps);
          }
          return resolveMegaplay(
            media.idMal ?? siteIds?.malId ?? null,
            anilistId,
            episode,
            options,
            deps,
          );
        }),
      ),
    ),
    // Skip times are episode-wide (not per server), so one AniSkip lookup is
    // attached to the response instead of being repeated on every source.
    deps.getSkipTimes(malId, episode).catch(() => null),
  ]);

  const sources = resolutions.flatMap((resolution) => resolution.sources);
  const failures = resolutions.flatMap((resolution) => resolution.failures);
  const providers: ProviderResult[] = resolutions.map((resolution) => ({
    provider: resolution.provider,
    available: resolution.sources.length > 0,
    error: resolution.error,
  }));

  return {
    provider: options.provider,
    anime: mapAnimeSummary(media),
    episode,
    type: options.type,
    skip: skip ?? { intro: null, outro: null },
    sources,
    failures,
    providers,
  };
}
