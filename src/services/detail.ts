import { CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { mapMediaDetail } from "../mappers/detail";
import { getMalEnrichment } from "../providers/mal";
import { fetchMediaDetail } from "./anilist";

type Deps = {
  fetchMediaDetail: typeof fetchMediaDetail;
  getMalEnrichment: typeof getMalEnrichment;
};

export async function getAnimeDetail(
  id: number,
  deps: Deps = { fetchMediaDetail, getMalEnrichment },
) {
  return responseCache.getOrSet(
    cacheKey(`detail:${id}`),
    CACHE_TTL.detail,
    async () => {
      const media = await deps.fetchMediaDetail(id);
      const mal = await deps.getMalEnrichment(media.idMal ?? null);
      return mapMediaDetail(media, mal);
    },
  );
}
