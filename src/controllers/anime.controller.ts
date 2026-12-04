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

type StreamDeps = {
  getEpisodeStreams: typeof getEpisodeStreams;
};

export async function getAnimeDetailPage(
  id: number,
  deps: DetailDeps = { getAnimeDetail },
) {
  return { data: await deps.getAnimeDetail(id) };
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
      : EPISODE_CACHE_SECONDS,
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
