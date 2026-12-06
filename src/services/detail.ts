import { CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { recordProviderFallback } from "../lib/metrics";
import { mapMediaDetail } from "../mappers/detail";
import type { MalEnrichment } from "../providers/mal";
import { getMalEnrichment } from "../providers/mal";
import { fetchMediaDetail, fetchMediaMalId } from "./anilist";

type Deps = {
  fetchMediaDetail: typeof fetchMediaDetail;
  fetchMediaMalId: typeof fetchMediaMalId;
  getMalEnrichment: typeof getMalEnrichment;
};

export async function getAnimeDetail(
  id: number,
  deps: Deps = { fetchMediaDetail, fetchMediaMalId, getMalEnrichment },
) {
  return responseCache.getOrSet(
    cacheKey(`detail:${id}`),
    CACHE_TTL.detail,
    async () => {
      // AniList and MAL do not depend on each other once the MAL id is known,
      // so the MAL scrape starts as soon as the small id query returns instead
      // of waiting for the full detail payload.
      const malPromise = deps
        .fetchMediaMalId(id)
        .then((malId) => deps.getMalEnrichment(malId))
        .catch(() => undefined);

      const media = await deps.fetchMediaDetail(id);

      const resolved = await malPromise;
      let mal: MalEnrichment | null = resolved ?? null;
      if (resolved === undefined && media.idMal) {
        // The MAL id query failed, so retry the enrichment with the id from
        // the detail payload. A real "no MAL data" result is null, not
        // undefined, so it is not scraped twice.
        recordProviderFallback("mal", "detail_id_lookup_failed");
        mal = await deps.getMalEnrichment(media.idMal).catch(() => null);
      }

      return mapMediaDetail(media, mal);
    },
  );
}
