import { airingTtl, CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { OverloadError } from "../lib/errors";
import { recordProviderFallback } from "../lib/metrics";
import { mapAnimeSummary } from "../mappers/detail";
import {
  getAnikotoEpisodes,
  getAnikotoServers,
  type AnikotoEpisode,
} from "../providers/anikoto";
import { getSiteIds, siteIdHint, type ProviderName } from "../providers/mapper";
import { getMalEpisodes, getMalMetadata, type MalEpisode } from "../providers/mal";
import {
  getMegaPlayEpisodeAvailability,
  type MegaPlayAvailability,
} from "../providers/megaplay";
import {
  lookupTmdbEpisode,
  type TmdbEpisodeData,
  type TmdbEpisodeLookupResult,
} from "../providers/tmdb";
import type { EpisodeListResponse } from "../schemas/episodes";
import { fetchMediaBasic, type AniListMediaBasic } from "./anilist";

type ProviderEpisode = {
  num: number;
  id: string;
  title: string;
};

export type EpisodeOptions = {
  probe?: boolean;
  provider?: ProviderName | "all";
};

export type EpisodeDeps = {
  fetchMediaBasic: typeof fetchMediaBasic;
  getSiteIds: typeof getSiteIds;
  getAnikotoEpisodes: typeof getAnikotoEpisodes;
  getAnikotoServers: typeof getAnikotoServers;
  getMalMetadata: typeof getMalMetadata;
  getMalEpisodes: typeof getMalEpisodes;
  lookupTmdbEpisode: typeof lookupTmdbEpisode;
  getMegaPlayEpisodeAvailability: typeof getMegaPlayEpisodeAvailability;
};

const defaultDeps: EpisodeDeps = {
  fetchMediaBasic,
  getSiteIds,
  getAnikotoEpisodes,
  getAnikotoServers,
  getMalMetadata,
  getMalEpisodes,
  lookupTmdbEpisode,
  getMegaPlayEpisodeAvailability,
};

type EpisodeBucket = {
  number: number;
  anikoto?: AnikotoEpisode;
  megaplay: MegaPlayAvailability | null;
  streamingTitle: string | null;
  streamingThumbnail: string | null;
};

const GENERIC_TITLE = /^Episode\s+\d+(?:\.\d+)?$/i;
const PROVIDER_PROBE_LIMIT = 50;
const METADATA_LIMIT = 100;
/** Network fan-out for the per-episode TMDB/MegaPlay/Anikoto lookups. */
const PROBE_CONCURRENCY = 2;
/**
 * TMDB drops connections when a single request fans out too far, but 4 left
 * most of a 64-episode list waiting. 6 is the measured point where parallel
 * lookups still complete without ECONNRESET (retries cover the rest).
 */
const TMDB_CONCURRENCY = 6;
/** A payload built while TMDB was failing is cached briefly, not for an hour. */
const PARTIAL_PAYLOAD_TTL = 30;

function isUsefulTitle(title: string | null | undefined): title is string {
  return Boolean(title && title.trim() && !GENERIC_TITLE.test(title.trim()));
}

/** Per-episode failures degrade to metadata fallbacks; overload does not. */
function degradeToNull(error: unknown): null {
  if (error instanceof OverloadError) throw error;
  return null;
}

function degradeToEmpty(error: unknown): never[] {
  if (error instanceof OverloadError) throw error;
  return [];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoDate(value: string | null | undefined): string | null {
  return value && ISO_DATE.test(value) ? value : null;
}

/**
 * Whether an episode belongs in the response.
 *
 * Only episodes that have aired are listed: a known air date must not be in
 * the future, and an episode without a date is still aired when AniList's
 * `nextAiringEpisode` says its number has passed. An episode airing today is
 * hidden until TMDB has a still and a real title, otherwise the UI renders a
 * broken card for an episode the providers have not indexed yet.
 */
export function isEpisodeVisible(
  episode: {
    number: number;
    aired: string | null;
    title: string | null;
    thumbnail: string | null;
  },
  airedCount: number,
  today: string,
): boolean {
  const aired = isoDate(episode.aired);
  const hasAired = aired ? aired <= today : episode.number <= airedCount;
  if (!hasAired) return false;
  if (aired === today) {
    return Boolean(episode.thumbnail) && isUsefulTitle(episode.title);
  }
  return true;
}

function pickTitle(
  bucket: EpisodeBucket,
  tmdb: TmdbEpisodeData | null,
  mal: MalEpisode | null,
): string {
  return (
    tmdb?.title ||
    mal?.title ||
    bucket.streamingTitle ||
    (isUsefulTitle(bucket.anikoto?.title) && bucket.anikoto.title) ||
    `Episode ${bucket.number}`
  );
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

function emptyAvailability() {
  return {
    available: false,
    episodeId: null,
    servers: null,
  };
}

function serverCounts(servers: Array<{ type: "sub" | "dub" | "raw" }>) {
  return {
    sub: servers.filter((server) => server.type === "sub").length,
    dub: servers.filter((server) => server.type === "dub").length,
    raw: servers.filter((server) => server.type === "raw").length,
  };
}

async function probeAnikotoServers(
  bucket: EpisodeBucket,
  deps: EpisodeDeps,
): Promise<{ sub: number; dub: number; raw: number } | null> {
  if (!bucket.anikoto) return null;
  const servers = await deps
    .getAnikotoServers(bucket.anikoto.id)
    .catch(degradeToEmpty);
  return serverCounts(servers);
}

/**
 * AniList reports the planned episode count even while a show is airing. Only
 * episodes that have actually aired can have a MegaPlay stream, so keep
 * upcoming episodes in the list but do not claim they are available.
 */
function airedTotal(media: AniListMediaBasic): number {
  const airingMax = media.nextAiringEpisode
    ? Math.max(media.nextAiringEpisode.episode - 1, 0)
    : null;

  if (media.status === "NOT_YET_RELEASED") return 0;
  if (media.status === "RELEASING" || media.status === "HIATUS") {
    return airingMax ?? media.episodes ?? 0;
  }
  if (media.status === "FINISHED" || media.status === "CANCELLED") {
    return media.episodes ?? airingMax ?? 0;
  }

  return airingMax ?? media.episodes ?? 0;
}

/**
 * MegaPlay serves AniList/MAL-numbered episodes 1..N, so the list length is
 * the count MegaPlay can address. MAL's episode list is the closest published
 * count; AniList's planned count and any provider maximum are merged in so a
 * stale MAL total never truncates the list.
 */
function episodeTotal(
  media: AniListMediaBasic,
  malTotal: number | null,
  malEpisodeCount: number,
  providerMax: number,
): number | null {
  const aired = media.nextAiringEpisode
    ? Math.max(media.nextAiringEpisode.episode - 1, 0)
    : 0;
  const total = Math.max(
    malTotal ?? 0,
    media.episodes ?? 0,
    malEpisodeCount,
    providerMax,
    aired,
  );
  return total > 0 ? total : null;
}

export type EpisodePayload = {
  data: EpisodeListResponse["data"];
  /** At least one TMDB lookup failed transiently while this was built. */
  partial: boolean;
  /**
   * TTL picked from the show's next airing episode (30 days once completed).
   * Optional because entries cached before this field existed lack it.
   */
  cacheSeconds?: number;
};

/**
 * Redis TTL and `Cache-Control` for a list: a completed list never changes
 * again, an airing one expires just before the next episode.
 */
export function episodeListTtl(
  status: string | null,
  next: { timeUntilAiring: number } | null,
): number {
  const completed = status === "FINISHED" || status === "CANCELLED";
  return airingTtl(
    next,
    completed ? CACHE_TTL.episodesCompleted : CACHE_TTL.episodes,
  );
}

/**
 * Episode list plus whether its metadata is complete. Routes use the flag to
 * shorten the response `Cache-Control`, so a payload built while TMDB was
 * failing is not given the full hour of browser/CDN caching.
 */
export async function getAnimeEpisodesEntry(
  anilistId: number,
  options: EpisodeOptions = {},
  deps: EpisodeDeps = defaultDeps,
): Promise<EpisodePayload> {
  const provider = options.provider ?? "megaplay";
  const probe = options.probe ?? true;

  // The version prefix keeps entries built under older list rules (and the
  // older payload shape) out of the persistent cache: v2 added the partial
  // metadata flag, v3 hides unaired episodes, v4 adds nextAiringEpisode.
  return responseCache.getOrSet(
    cacheKey(`episodes:v4:${anilistId}`, { provider, probe }),
    (value: EpisodePayload) => {
      if (value.partial) return PARTIAL_PAYLOAD_TTL;
      if (value.cacheSeconds) return value.cacheSeconds;
      return episodeListTtl(
        value.data.anime.status,
        value.data.nextAiringEpisode ?? null,
      );
    },
    () => loadAnimeEpisodes(anilistId, provider, probe, deps),
  );
}

export async function getAnimeEpisodes(
  anilistId: number,
  options: EpisodeOptions = {},
  deps: EpisodeDeps = defaultDeps,
): Promise<EpisodeListResponse["data"]> {
  return (await getAnimeEpisodesEntry(anilistId, options, deps)).data;
}

/** Exported so tests can inspect the partial flag the response cache stores. */
export async function loadAnimeEpisodes(
  anilistId: number,
  provider: ProviderName | "all",
  probe: boolean,
  deps: EpisodeDeps = defaultDeps,
): Promise<EpisodePayload> {
  const media = await deps.fetchMediaBasic(anilistId);
  const wantsAll = provider === "all";
  const wantsAnikoto = wantsAll || provider === "anikoto";
  const malId = media.idMal ?? null;

  const aired = airedTotal(media);
  // MegaPlay availability only needs the media payload, so its probes start
  // with the mapping/MAL stage instead of waiting for the provider episode
  // lists. Every bucket 1..N exists once `total` is known, so the first
  // `PROVIDER_PROBE_LIMIT` aired episodes are exactly 1..min(aired, limit).
  const megaplayProbeNumbers = Array.from(
    { length: Math.min(aired, PROVIDER_PROBE_LIMIT) },
    (_, index) => index + 1,
  );
  const megaplayProbes = mapLimit(
    megaplayProbeNumbers,
    PROBE_CONCURRENCY,
    (number) =>
      deps
        .getMegaPlayEpisodeAvailability(malId, anilistId, number)
        .catch(degradeToNull),
  );

  // Anikoto is the only title-based provider left, so the mapping is skipped
  // entirely for a MegaPlay-only list.
  const [siteIds, malMeta, malEpisodeRows] = await Promise.all([
    wantsAnikoto
      ? deps
          .getSiteIds(
            anilistId,
            wantsAll ? undefined : (provider as ProviderName),
            // The media payload already carries the title and MAL id.
            siteIdHint(media),
          )
          .catch(degradeToNull)
      : Promise.resolve(null),
    malId
      ? deps.getMalMetadata(malId).catch(degradeToNull)
      : Promise.resolve(null),
    malId ? deps.getMalEpisodes(malId).catch(degradeToEmpty) : Promise.resolve([]),
  ]);

  const anikotoEpisodes: ProviderEpisode[] =
    wantsAnikoto && siteIds?.siteIds.anikoto
      ? await deps
          .getAnikotoEpisodes(siteIds.siteIds.anikoto)
          .catch(degradeToEmpty)
      : [];

  const buckets = new Map<number, EpisodeBucket>();

  const getBucket = (number: number): EpisodeBucket => {
    const existing = buckets.get(number);
    if (existing) return existing;

    const streaming = media.streamingEpisodes?.[Math.round(number) - 1];
    const bucket: EpisodeBucket = {
      number,
      megaplay: null,
      streamingTitle: streaming?.title?.trim() || null,
      streamingThumbnail: streaming?.thumbnail ?? null,
    };
    buckets.set(number, bucket);
    return bucket;
  };

  for (const episode of anikotoEpisodes) {
    if (Number.isInteger(episode.num)) getBucket(episode.num).anikoto = episode;
  }

  const providerMax = Math.max(0, ...anikotoEpisodes.map((episode) => episode.num));
  const total = episodeTotal(
    media,
    malMeta?.episodes ?? null,
    malEpisodeRows.length,
    providerMax,
  );

  if (total) {
    for (let number = 1; number <= total; number += 1) getBucket(number);
  }

  const ordered = [...buckets.values()].sort((a, b) => a.number - b.number);

  // AniList entries are per-season, so the entry's year identifies which TMDB
  // season it is when the title carries no season marker.
  const seasonYear = media.startDate?.year ?? media.seasonYear ?? null;
  const animeTitle =
    media.title?.english ||
    media.title?.romaji ||
    media.title?.userPreferred ||
    media.title?.native;

  // Probing Anikoto server lists is the expensive part, so only the episodes
  // that were actually requested are probed, with a hard ceiling.
  const probeLength = probe && wantsAnikoto ? Math.min(ordered.length, 50) : 0;

  // TMDB metadata, the Anikoto server probes and the MegaPlay probes (started
  // above) are independent of each other and run together.
  const [megaplayAvailability, tmdbRows, probes] = await Promise.all([
    megaplayProbes,
    mapLimit(ordered.slice(0, METADATA_LIMIT), TMDB_CONCURRENCY, (bucket) =>
      deps
        .lookupTmdbEpisode(animeTitle, bucket.number, seasonYear)
        .catch(
          (error): TmdbEpisodeLookupResult => {
            if (error instanceof OverloadError) throw error;
            return { data: null, transient: true };
          },
        ),
    ),
    mapLimit(ordered.slice(0, probeLength), PROBE_CONCURRENCY, (bucket) =>
      probeAnikotoServers(bucket, deps),
    ),
  ]);

  megaplayProbeNumbers.forEach((number, index) => {
    const bucket = buckets.get(number);
    if (bucket) bucket.megaplay = megaplayAvailability[index] ?? null;
  });

  const tmdbByNumber = new Map<number, TmdbEpisodeData | null>();
  let partial = false;
  ordered.slice(0, METADATA_LIMIT).forEach((bucket, index) => {
    const row = tmdbRows[index] ?? null;
    if (row?.transient) partial = true;
    tmdbByNumber.set(bucket.number, row?.data ?? null);
  });
  const malByNumber = new Map(
    malEpisodeRows.map((episode) => [episode.number, episode]),
  );

  const built = ordered.map((bucket, index) => {
    const anikotoProbe = wantsAnikoto ? probes[index] : null;
    const tmdb = tmdbByNumber.get(bucket.number) ?? null;
    const malRow = malByNumber.get(bucket.number) ?? null;

    if (
      !tmdb &&
      (malRow ||
        bucket.streamingTitle ||
        isUsefulTitle(bucket.anikoto?.title))
    ) {
      recordProviderFallback("tmdb", "episode_metadata");
    }

    const megaplayAvailable =
      bucket.number <= aired &&
      (bucket.megaplay
        ? bucket.megaplay.sub || bucket.megaplay.dub
        : true);
    const megaplayServers = bucket.megaplay
      ? {
          sub: bucket.megaplay.sub ? 1 : 0,
          dub: bucket.megaplay.dub ? 1 : 0,
          raw: 0,
        }
      : null;

    return {
      number: bucket.number,
      title: pickTitle(bucket, tmdb, malRow),
      description: tmdb?.description ?? null,
      titles: {
        anikoto: wantsAnikoto ? (bucket.anikoto?.title ?? null) : null,
        megaplay: null,
      },
      thumbnail: tmdb?.thumbnail ?? bucket.streamingThumbnail,
      aired: tmdb?.aired ?? malRow?.aired ?? null,
      duration: media.duration ?? null,
      filler: malRow?.filler ?? false,
      recap: malRow?.recap ?? false,
      providers: {
        anikoto: wantsAnikoto
          ? {
              available: Boolean(bucket.anikoto),
              episodeId: bucket.anikoto?.id ?? null,
              servers: anikotoProbe ?? null,
            }
          : emptyAvailability(),
        megaplay: {
          available: megaplayAvailable,
          episodeId: megaplayAvailable ? String(bucket.number) : null,
          servers: megaplayAvailable ? megaplayServers : null,
        },
      },
    };
  });

  const today = new Date().toISOString().slice(0, 10);
  const episodes = built.filter((episode) =>
    isEpisodeVisible(episode, aired, today),
  );

  const summary = {
    totalEpisodes: total,
    anikoto: { sub: 0, dub: 0, raw: 0 },
    megaplay: { sub: 0, dub: 0, raw: 0 },
  };

  for (const episode of episodes) {
    for (const providerName of ["anikoto", "megaplay"] as const) {
      const servers = episode.providers[providerName].servers;
      if (!servers) continue;
      if (servers.sub > 0) summary[providerName].sub += 1;
      if (servers.dub > 0) summary[providerName].dub += 1;
      if (servers.raw > 0) summary[providerName].raw += 1;
    }
  }

  // A finished list never changes again, so it is kept for 30 days. An airing
  // list expires with the next episode, so the new episode is never hidden by
  // a stale list.
  return {
    partial,
    cacheSeconds: episodeListTtl(media.status, media.nextAiringEpisode),
    data: {
      provider,
      probed: probe,
      anime: mapAnimeSummary(media),
      nextAiringEpisode: media.nextAiringEpisode,
      episodes,
      summary,
    },
  };
}
