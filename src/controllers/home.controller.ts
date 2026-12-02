import { CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { mapAnime, toPagination } from "../mappers/anime";
import type { HomeQuery } from "../schemas/params";
import { fetchHomeFeed } from "../services/anilist";
import { currentSeason } from "../utils/season";

type Deps = {
  fetchHomeFeed: typeof fetchHomeFeed;
};

export async function getHome(
  { page, perPage }: HomeQuery,
  deps: Deps = { fetchHomeFeed },
) {
  const now = currentSeason();

  return responseCache.getOrSet(
    cacheKey("home", {
      page,
      perPage,
      season: now.season,
      year: now.year,
    }),
    CACHE_TTL.home,
    async () => {
      const feed = await deps.fetchHomeFeed(page, perPage);

      return {
        data: {
          trending: (feed.trending.media ?? []).map(mapAnime),
          popular: (feed.popular.media ?? []).map(mapAnime),
          topRated: (feed.topRated.media ?? []).map(mapAnime),
          topAiring: (feed.topAiring.media ?? []).map(mapAnime),
          upcoming: (feed.upcoming.media ?? []).map(mapAnime),
        },
        pagination: toPagination(feed.trending.pageInfo),
      };
    },
  );
}
