import { airingTtl } from "../lib/cache";
import type {
  EpisodeParams,
  EpisodeQuery,
  StreamQuery,
} from "../schemas/params";
import { getAnimeDetail } from "../services/detail";
import { getAnimeEpisodesEntry } from "../services/episodes";
import { getEpisodeStreams } from "../services/streams";

type DetailDeps = {
  getAnimeDetail: typeof getAnimeDetail;
};

type EpisodeDeps = {
  getAnimeEpisodesEntry: typeof getAnimeEpisodesEntry;
};

const EPISODE_CACHE_SECONDS = 3_600;
/** Metadata was incomplete, so clients should re-check sooner. */
const PARTIAL_EPISODE_CACHE_SECONDS = 30;
/** Browser cache cap for detail; a next airing sooner than this shortens it. */
const DETAIL_CACHE_SECONDS = 21_600;

type StreamDeps = {
  getEpisodeStreams: typeof getEpisodeStreams;
};

export async function getAnimeDetailPage(
  id: number,
  deps: DetailDeps = { getAnimeDetail },
) {
  const detail = await deps.getAnimeDetail(id);

  return {
    data: detail,
    cacheSeconds: Math.min(
      airingTtl(detail.nextAiringEpisode, DETAIL_CACHE_SECONDS),
      DETAIL_CACHE_SECONDS,
    ),
  };
}

export async function getAnimeEpisodesPage(
  id: number,
  query: EpisodeQuery,
  deps: EpisodeDeps = { getAnimeEpisodesEntry },
) {
  const entry = await deps.getAnimeEpisodesEntry(id, {
    provider: query.provider,
    probe: query.probe,
  });

  return {
    data: entry.data,
    cacheSeconds: entry.partial
      ? PARTIAL_EPISODE_CACHE_SECONDS
      : (entry.cacheSeconds ?? EPISODE_CACHE_SECONDS),
  };
}

export async function getAnimeStreamsPage(
  params: EpisodeParams,
  query: StreamQuery,
  baseUrl: string,
  deps: StreamDeps = { getEpisodeStreams },
) {
  return {
    data: await deps.getEpisodeStreams(params.id, params.ep, {
      type: query.type,
      provider: query.provider,
      baseUrl,
    }),
  };
}
