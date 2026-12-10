import { airingTtl, freshAiring } from "../lib/cache";
import type {
  EpisodeParams,
  EpisodeQuery,
  StreamQuery,
} from "../schemas/params";
import { getAnimeDetail } from "../services/detail";
import { episodeListTtl, getAnimeEpisodesEntry } from "../services/episodes";
import { getEpisodeStreams } from "../services/streams";

type DetailDeps = {
  getAnimeDetail: typeof getAnimeDetail;
};

type EpisodeDeps = {
  getAnimeEpisodesEntry: typeof getAnimeEpisodesEntry;
};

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
  // The cached countdown was computed when the payload was loaded.
  const nextAiringEpisode = freshAiring(detail.nextAiringEpisode);

  return {
    data: { ...detail, nextAiringEpisode },
    cacheSeconds: Math.min(
      airingTtl(nextAiringEpisode, DETAIL_CACHE_SECONDS),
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
  const nextAiringEpisode = freshAiring(entry.data.nextAiringEpisode);

  return {
    data: { ...entry.data, nextAiringEpisode },
    cacheSeconds: entry.partial
      ? PARTIAL_EPISODE_CACHE_SECONDS
      : episodeListTtl(entry.data.anime.status, nextAiringEpisode),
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
