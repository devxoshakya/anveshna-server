import { CACHE_TTL, responseCache } from "../lib/cache";
import { recordCacheRefresh } from "../lib/metrics";
import { mapTopAiringAnime, mapUpcomingAnime } from "../mappers/anime";
import { fetchTopAiring, fetchUpcoming } from "../services/anilist";
import { currentSeason, nextSeason } from "../utils/season";

type Deps = {
  fetchTopAiring: typeof fetchTopAiring;
  fetchUpcoming: typeof fetchUpcoming;
};

/**
 * The two home shelves have very different lifetimes, so they are cached (and
 * refreshed) independently: only the expired shelf triggers an AniList call.
 */
export async function getHome(
  deps: Deps = { fetchTopAiring, fetchUpcoming },
) {
  const upcomingSeason = nextSeason(currentSeason());

  const [topAiring, upcoming] = await Promise.all([
    responseCache.getOrSet(
      "home:top-airing:6",
      CACHE_TTL.topAiring,
      async () => {
        recordCacheRefresh("home_top_airing");
        const page = await deps.fetchTopAiring();
        return (page.media ?? []).map(mapTopAiringAnime);
      },
    ),
    responseCache.getOrSet(
      `home:upcoming:6:${upcomingSeason.season}:${upcomingSeason.year}`,
      CACHE_TTL.upcoming,
      async () => {
        recordCacheRefresh("home_upcoming");
        const page = await deps.fetchUpcoming(
          upcomingSeason.season,
          upcomingSeason.year,
        );
        return (page.media ?? []).map(mapUpcomingAnime);
      },
    ),
  ]);

  return { data: { topAiring, upcoming } };
}
