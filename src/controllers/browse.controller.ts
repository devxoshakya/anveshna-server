import { CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { mapAnime, toPagination } from "../mappers/anime";
import type { SearchQuery, TrendingQuery } from "../schemas/params";
import { fetchMediaPage } from "../services/anilist";
import { currentSeason } from "../utils/season";

type Deps = {
  fetchMediaPage: typeof fetchMediaPage;
};

export async function getTrending(
  query: TrendingQuery,
  deps: Deps = { fetchMediaPage },
) {
  const now = currentSeason();
  const season = query.season ?? now.season;
  const year = query.year ?? now.year;

  return responseCache.getOrSet(
    cacheKey("trending", {
      page: query.page,
      perPage: query.perPage,
      season,
      year,
    }),
    CACHE_TTL.trending,
    async () => {
      const page = await deps.fetchMediaPage({
        page: query.page,
        perPage: query.perPage,
        season,
        year,
        sort: "TRENDING_DESC",
      });

      return {
        data: (page.media ?? []).map(mapAnime),
        pagination: toPagination(page.pageInfo),
      };
    },
  );
}

export async function searchAnime(
  query: SearchQuery,
  deps: Deps = { fetchMediaPage },
) {
  const genres = query.genres
    ?.split(",")
    .map((genre) => genre.trim())
    .filter(Boolean);
  const uniqueGenres = genres ? [...new Set(genres)] : [];

  // Normalize only the cache key: "Action,Fantasy" and " fantasy,action " must
  // not create two entries. The upstream query keeps the caller's values.
  const normalizedQuery = query.q?.trim().toLowerCase().slice(0, 200) ?? "";

  return responseCache.getOrSet(
    cacheKey("search", {
      q: normalizedQuery,
      page: query.page,
      perPage: query.perPage,
      genres: [...uniqueGenres].sort().join(","),
      season: query.season ?? "",
      year: query.year ?? "",
      format: query.format ?? "",
      status: query.status ?? "",
      sort: query.sort,
    }),
    CACHE_TTL.search,
    async () => {
      const page = await deps.fetchMediaPage({
        page: query.page,
        perPage: query.perPage,
        search: query.q,
        genres: uniqueGenres.length ? uniqueGenres : null,
        season: query.season,
        year: query.year,
        format: query.format,
        status: query.status,
        sort: query.sort,
      });

      return {
        data: (page.media ?? []).map(mapAnime),
        pagination: toPagination(page.pageInfo),
      };
    },
  );
}
