import { mapAnime, toPagination } from "../mappers/anime";
import type { HomeQuery } from "../schemas/params";
import { fetchHomeFeed } from "../services/anilist";

type Deps = {
  fetchHomeFeed: typeof fetchHomeFeed;
};

export async function getHome(
  { page, perPage }: HomeQuery,
  deps: Deps = { fetchHomeFeed },
) {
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
}
