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

  const page = await deps.fetchMediaPage({
    page: query.page,
    perPage: query.perPage,
    season: query.season ?? now.season,
    year: query.year ?? now.year,
    sort: "TRENDING_DESC",
  });

  return {
    data: (page.media ?? []).map(mapAnime),
    pagination: toPagination(page.pageInfo),
  };
}

export async function searchAnime(
  query: SearchQuery,
  deps: Deps = { fetchMediaPage },
) {
  const genres = query.genres
    ?.split(",")
    .map((genre) => genre.trim())
    .filter(Boolean);

  const page = await deps.fetchMediaPage({
    page: query.page,
    perPage: query.perPage,
    search: query.q,
    genres: genres?.length ? genres : null,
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
}
