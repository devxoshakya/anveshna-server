import { CACHE_TTL, cacheKey, responseCache } from "../lib/cache";
import { recordCacheRefresh } from "../lib/metrics";
import {
  mapAnime,
  mapCompactAnime,
  mapExpandedAnime,
  toPagination,
} from "../mappers/anime";
import type { ListingQuery, SearchQuery, TrendingQuery } from "../schemas/params";
import {
  fetchMediaPage,
  fetchPopular,
  fetchTopRated,
  fetchTrendingCompact,
  fetchTrendingExpanded,
} from "../services/anilist";
import { currentSeason } from "../utils/season";

type Deps = {
  fetchMediaPage: typeof fetchMediaPage;
  fetchTrendingCompact: typeof fetchTrendingCompact;
  fetchTrendingExpanded: typeof fetchTrendingExpanded;
  fetchPopular: typeof fetchPopular;
  fetchTopRated: typeof fetchTopRated;
};

const defaultDeps: Deps = {
  fetchMediaPage,
  fetchTrendingCompact,
  fetchTrendingExpanded,
  fetchPopular,
  fetchTopRated,
};

export async function getTrending(
  query: TrendingQuery,
  deps: Deps = defaultDeps,
) {
  const now = currentSeason();
  const season = query.season ?? now.season;
  const year = query.year ?? now.year;
  const view = query.view ?? "expanded";
  const perPage = query.perPage ?? (view === "compact" ? 24 : 21);
  const page = query.page;

  if (view === "compact") {
    // Distinct GraphQL selection and cache entry from expanded trending.
    const result = await responseCache.getOrSet(
      `trending:compact:${season}:${year}:${page}:${perPage}`,
      CACHE_TTL.trendingCompact,
      async () => {
        recordCacheRefresh("trending_compact");
        const upstream = await deps.fetchTrendingCompact({
          page,
          perPage,
          season,
          year,
        });

        return {
          data: (upstream.media ?? []).map(mapCompactAnime),
          pagination: toPagination(upstream.pageInfo),
        };
      },
    );

    return result;
  }

  const result = await responseCache.getOrSet(
    `trending:expanded:${season}:${year}:${page}:${perPage}`,
    CACHE_TTL.trendingExpanded,
    async () => {
      recordCacheRefresh("trending_expanded");
      const upstream = await deps.fetchTrendingExpanded({
        page,
        perPage,
        season,
        year,
      });

      return {
        data: (upstream.media ?? []).map(mapExpandedAnime),
        pagination: toPagination(upstream.pageInfo),
      };
    },
  );

  return result;
}

export async function getPopular(
  query: ListingQuery,
  deps: Deps = defaultDeps,
) {
  return responseCache.getOrSet(
    `popular:${query.page}:${query.perPage}`,
    CACHE_TTL.popular,
    async () => {
      recordCacheRefresh("popular");
      const page = await deps.fetchPopular(query.page, query.perPage);

      return {
        data: (page.media ?? []).map(mapCompactAnime),
        pagination: toPagination(page.pageInfo),
      };
    },
  );
}

export async function getTopRated(
  query: ListingQuery,
  deps: Deps = defaultDeps,
) {
  return responseCache.getOrSet(
    `top-rated:${query.page}:${query.perPage}`,
    CACHE_TTL.topRated,
    async () => {
      recordCacheRefresh("top_rated");
      const page = await deps.fetchTopRated(query.page, query.perPage);

      return {
        data: (page.media ?? []).map(mapCompactAnime),
        pagination: toPagination(page.pageInfo),
      };
    },
  );
}

export async function searchAnime(
  query: SearchQuery,
  deps: Pick<Deps, "fetchMediaPage"> = defaultDeps,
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
