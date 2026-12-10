import { airingTtl, CACHE_TTL, responseCache } from "../lib/cache";
import { recordCacheRefresh } from "../lib/metrics";
import { mapMediaDetail } from "../mappers/detail";
import type { AnimeDetail } from "../schemas/detail";
import { fetchMediaDetail } from "./anilist";

type Deps = {
  fetchMediaDetail: typeof fetchMediaDetail;
};

export async function getAnimeDetail(
  id: number,
  deps: Deps = { fetchMediaDetail },
) {
  return responseCache.getOrSet<AnimeDetail>(
    // The v2 prefix keeps detail DTOs cached before nextAiringEpisode existed
    // from being served without it after a deploy.
    `anime:v2:${id}`,
    // Airing shows refresh with the next episode instead of after a fixed day.
    (detail) => airingTtl(detail.nextAiringEpisode, CACHE_TTL.detail),
    async () => {
      recordCacheRefresh("anime_detail");
      return mapMediaDetail(await deps.fetchMediaDetail(id));
    },
  );
}
