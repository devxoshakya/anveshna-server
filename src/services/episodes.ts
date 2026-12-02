import { mapAnimeSummary } from "../mappers/detail";
import {
  getAnikotoEpisodes,
  getAnikotoServers,
  type AnikotoEpisode,
} from "../providers/anikoto";
import {
  getDesidubEpisodes,
  getDesidubServers,
  type DesidubEpisode,
} from "../providers/desidub";
import { getSiteIds } from "../providers/mapper";
import type { EpisodeListResponse } from "../schemas/episodes";
import { fetchMediaBasic, type AniListMediaBasic } from "./anilist";

type ProviderEpisode = {
  num: number;
  id: string;
  title: string;
};

export type EpisodeDeps = {
  fetchMediaBasic: typeof fetchMediaBasic;
  getSiteIds: typeof getSiteIds;
  getAnikotoEpisodes: typeof getAnikotoEpisodes;
  getDesidubEpisodes: typeof getDesidubEpisodes;
  getAnikotoServers: typeof getAnikotoServers;
  getDesidubServers: typeof getDesidubServers;
};

const defaultDeps: EpisodeDeps = {
  fetchMediaBasic,
  getSiteIds,
  getAnikotoEpisodes,
  getDesidubEpisodes,
  getAnikotoServers,
  getDesidubServers,
};

type ProbeResult = {
  servers: { sub: number; dub: number; raw: number } | null;
  dubGroups: string[];
};

type EpisodeBucket = {
  number: number;
  anikoto?: AnikotoEpisode;
  desidub?: DesidubEpisode;
  megaplay: boolean;
  streamingTitle: string | null;
  streamingThumbnail: string | null;
};

const GENERIC_TITLE = /^Episode\s+\d+(?:\.\d+)?$/i;

function isUsefulTitle(title: string | null | undefined): title is string {
  return Boolean(title && title.trim() && !GENERIC_TITLE.test(title.trim()));
}

function pickTitle(bucket: EpisodeBucket): string {
  return (
    bucket.streamingTitle ||
    (isUsefulTitle(bucket.anikoto?.title) && bucket.anikoto.title) ||
    (isUsefulTitle(bucket.desidub?.title) && bucket.desidub.title) ||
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

function emptyProbe(): ProbeResult {
  return { servers: null, dubGroups: [] };
}

async function probeServers(
  bucket: EpisodeBucket,
  deps: EpisodeDeps,
): Promise<{ anikoto: ProbeResult; desidub: ProbeResult }> {
  const [anikotoServers, desidubServers] = await Promise.all([
    bucket.anikoto
      ? deps.getAnikotoServers(bucket.anikoto.id).catch(() => [])
      : Promise.resolve([]),
    bucket.desidub
      ? deps.getDesidubServers(bucket.desidub.id).catch(() => [])
      : Promise.resolve([]),
  ]);

  const anikoto: ProbeResult = bucket.anikoto
    ? {
        servers: {
          sub: anikotoServers.filter((server) => server.type === "sub").length,
          dub: anikotoServers.filter((server) => server.type === "dub").length,
          raw: anikotoServers.filter((server) => server.type === "raw").length,
        },
        dubGroups: [],
      }
    : emptyProbe();

  const desidub: ProbeResult = bucket.desidub
    ? {
        servers: {
          sub: desidubServers.filter((server) => server.type === "sub").length,
          dub: desidubServers.filter((server) => server.type === "dub").length,
          raw: desidubServers.filter((server) => server.type === "raw").length,
        },
        dubGroups: Array.from(
          new Set(
            desidubServers
              .map((server) => server.dubGroup)
              .filter((group): group is string => Boolean(group)),
          ),
        ),
      }
    : emptyProbe();

  return { anikoto, desidub };
}

function totalFrom(media: AniListMediaBasic, episodes: EpisodeBucket[]): number {
  const providerMax = episodes.reduce(
    (max, episode) => Math.max(max, episode.number),
    0,
  );
  const airingMax = media.nextAiringEpisode
    ? media.nextAiringEpisode.episode - 1
    : 0;

  return Math.max(media.episodes ?? 0, providerMax, airingMax);
}

export async function getAnimeEpisodes(
  anilistId: number,
  options: { probe?: boolean } = {},
  deps: EpisodeDeps = defaultDeps,
): Promise<EpisodeListResponse["data"]> {
  const media = await deps.fetchMediaBasic(anilistId);
  const siteIds = await deps.getSiteIds(anilistId);

  const [anikotoEpisodes, desidubEpisodes] = await Promise.all([
    siteIds?.siteIds.anikoto
      ? deps.getAnikotoEpisodes(siteIds.siteIds.anikoto).catch(() => [])
      : Promise.resolve([] as ProviderEpisode[]),
    siteIds?.siteIds.desidub
      ? deps.getDesidubEpisodes(siteIds.siteIds.desidub).catch(() => [])
      : Promise.resolve([] as ProviderEpisode[]),
  ]);

  const buckets = new Map<number, EpisodeBucket>();

  const getBucket = (number: number): EpisodeBucket => {
    const existing = buckets.get(number);
    if (existing) return existing;

    const streaming = media.streamingEpisodes?.[Math.round(number) - 1];
    const bucket: EpisodeBucket = {
      number,
      megaplay: false,
      streamingTitle: streaming?.title?.trim() || null,
      streamingThumbnail: streaming?.thumbnail ?? null,
    };
    buckets.set(number, bucket);
    return bucket;
  };

  for (const episode of anikotoEpisodes) getBucket(episode.num).anikoto = episode;
  for (const episode of desidubEpisodes) getBucket(episode.num).desidub = episode;

  const knownTotal = totalFrom(media, [...buckets.values()]);
  const total = media.episodes ?? (knownTotal > 0 ? knownTotal : null);

  for (let number = 1; number <= (knownTotal || 0); number += 1) {
    getBucket(number).megaplay = true;
  }

  const ordered = [...buckets.values()].sort((a, b) => a.number - b.number);

  // Probing server lists is the expensive part: two provider requests per
  // episode. Cache makes repeat calls cheap, but keep a hard ceiling so a
  // 1000-episode show cannot turn one request into thousands of scrapes.
  const shouldProbe = options.probe !== false;
  const probeLength = shouldProbe ? Math.min(ordered.length, 50) : 0;
  const probes = await mapLimit(
    ordered.slice(0, probeLength),
    4,
    (bucket) => probeServers(bucket, deps),
  );

  const episodes = ordered.map((bucket, index) => {
    const probe = probes[index];
    const megaplayAvailable = bucket.megaplay;

    const anikotoProbe = probe?.anikoto ?? emptyProbe();
    const desidubProbe = probe?.desidub ?? emptyProbe();

    return {
      number: bucket.number,
      title: pickTitle(bucket),
      titles: {
        anikoto: bucket.anikoto?.title ?? null,
        desidub: bucket.desidub?.title ?? null,
        megaplay: megaplayAvailable ? `Episode ${bucket.number}` : null,
      },
      thumbnail: bucket.streamingThumbnail,
      aired: null,
      duration: media.duration ?? null,
      filler: false,
      recap: false,
      providers: {
        anikoto: {
          available: Boolean(bucket.anikoto),
          episodeId: bucket.anikoto?.id ?? null,
          servers: anikotoProbe.servers,
          dubGroups: anikotoProbe.dubGroups,
        },
        megaplay: {
          available: megaplayAvailable,
          episodeId: megaplayAvailable ? String(bucket.number) : null,
          servers: megaplayAvailable
            ? { sub: 1, dub: 1, raw: 0 }
            : null,
          dubGroups: [],
        },
        desidub: {
          available: Boolean(bucket.desidub),
          episodeId: bucket.desidub?.id ?? null,
          servers: desidubProbe.servers,
          dubGroups: desidubProbe.dubGroups,
        },
      },
    };
  });

  const summary = {
    totalEpisodes: total,
    anikoto: { sub: 0, dub: 0, raw: 0 },
    megaplay: { sub: 0, dub: 0, raw: 0 },
    desidub: { sub: 0, dub: 0, raw: 0 },
  };

  for (const episode of episodes) {
    for (const provider of ["anikoto", "megaplay", "desidub"] as const) {
      const servers = episode.providers[provider].servers;
      if (!servers) continue;
      if (servers.sub > 0) summary[provider].sub += 1;
      if (servers.dub > 0) summary[provider].dub += 1;
      if (servers.raw > 0) summary[provider].raw += 1;
    }
  }

  return {
    anime: mapAnimeSummary(media),
    episodes,
    summary,
  };
}
