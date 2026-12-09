import { CACHE_TTL, responseCache } from "../lib/cache";
import { recordCacheRefresh } from "../lib/metrics";
import { mapMediaDetail } from "../mappers/detail";
import { fetchMediaDetail } from "./anilist";

type Deps = {
  fetchMediaDetail: typeof fetchMediaDetail;
};

export async function getAnimeDetail(
  id: number,
  deps: Deps = { fetchMediaDetail },
) {
  return responseCache.getOrSet(
    `anime:${id}`,
    CACHE_TTL.detail,
    async () => {
      recordCacheRefresh("anime_detail");
      return mapMediaDetail(await deps.fetchMediaDetail(id));
    },
  );
}
