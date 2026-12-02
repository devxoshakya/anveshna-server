import type {
  EpisodeParams,
  EpisodeQuery,
  StreamQuery,
} from "../schemas/params";
import { getAnimeDetail } from "../services/detail";
import { getAnimeEpisodes } from "../services/episodes";
import { getEpisodeStreams } from "../services/streams";

type DetailDeps = {
  getAnimeDetail: typeof getAnimeDetail;
};

type EpisodeDeps = {
  getAnimeEpisodes: typeof getAnimeEpisodes;
};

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
  deps: EpisodeDeps = { getAnimeEpisodes },
) {
  return {
    data: await deps.getAnimeEpisodes(id, {
      provider: query.provider,
      probe: query.probe,
    }),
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
