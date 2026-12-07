import { trackProviderCall } from "../lib/metrics";
import { currentSeason, nextSeason, type Season } from "../utils/season";

const ANILIST_URL = "https://graphql.anilist.co";
const REQUEST_TIMEOUT_MS = 10_000;

export class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamError";
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export type AniListDate = {
  year: number | null;
  month: number | null;
  day: number | null;
} | null;

export type AniListMedia = {
  id: number;
  idMal: number | null;
  title: {
    romaji: string | null;
    english: string | null;
    native: string | null;
    userPreferred: string | null;
  } | null;
  description: string | null;
  coverImage: {
    extraLarge: string | null;
    large: string | null;
    color: string | null;
  } | null;
  bannerImage: string | null;
  type: string | null;
  format: string | null;
  status: string | null;
  season: string | null;
  seasonYear: number | null;
  startDate: AniListDate;
  episodes: number | null;
  duration: number | null;
  averageScore: number | null;
  meanScore: number | null;
  popularity: number | null;
  genres: string[] | null;
  isAdult: boolean | null;
  nextAiringEpisode: {
    episode: number;
    airingAt: number;
    timeUntilAiring: number;
  } | null;
  trailer: {
    id: string | null;
    site: string | null;
    thumbnail: string | null;
  } | null;
  siteUrl: string | null;
};

export type AniListPageInfo = {
  currentPage: number;
  hasNextPage: boolean;
  lastPage: number;
  perPage: number;
  total: number;
};

export type AniListPage = {
  pageInfo: AniListPageInfo;
  media: AniListMedia[] | null;
};

export type HomeFeed = {
  trending: AniListPage;
  popular: AniListPage;
  topRated: AniListPage;
  topAiring: AniListPage;
  upcoming: AniListPage;
};

export type AniListSummaryMedia = {
  id: number;
  idMal: number | null;
  title: AniListMedia["title"];
  coverImage: AniListMedia["coverImage"];
  bannerImage: string | null;
  type: string | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  season: string | null;
  seasonYear: number | null;
  startDate: AniListDate;
  averageScore: number | null;
  popularity: number | null;
};

export type AniListTag = {
  id: number;
  name: string;
  description: string | null;
  category: string | null;
  rank: number | null;
  isGeneralSpoiler: boolean | null;
  isMediaSpoiler: boolean | null;
  isAdult: boolean | null;
};

export type AniListStudio = {
  isMain: boolean;
  node: {
    id: number;
    name: string;
    siteUrl: string | null;
  };
};

export type AniListCharacter = {
  id: number;
  name: {
    full: string | null;
    native: string | null;
    alternative: string[] | null;
  } | null;
  image: {
    large: string | null;
    medium: string | null;
  } | null;
  description: string | null;
  siteUrl: string | null;
};

export type AniListVoiceActor = {
  id: number;
  name: {
    full: string | null;
    native: string | null;
  } | null;
  image: {
    large: string | null;
  } | null;
  languageV2: string | null;
};

export type AniListRelation = {
  relationType: string;
  node: AniListSummaryMedia;
};

export type AniListCharacterEdge = {
  role: string;
  node: AniListCharacter;
  voiceActors: AniListVoiceActor[] | null;
};

export type AniListRecommendation = {
  rating: number;
  mediaRecommendation: AniListSummaryMedia | null;
};

export type AniListExternalLink = {
  id: number;
  url: string;
  site: string;
  type: string | null;
};

export type AniListStreamingEpisode = {
  title: string;
  thumbnail: string | null;
  url: string;
  site: string;
};

export type AniListRanking = {
  rank: number;
  type: string;
  allTime: boolean | null;
  season: string | null;
  year: number | null;
  context: string;
};

export type AniListMediaBasic = AniListMedia & {
  streamingEpisodes: AniListStreamingEpisode[] | null;
};

export type AniListMediaDetail = AniListMedia & {
  synonyms: string[] | null;
  endDate: AniListDate;
  source: string | null;
  countryOfOrigin: string | null;
  favourites: number | null;
  tags: AniListTag[] | null;
  studios: {
    edges: AniListStudio[] | null;
  } | null;
  relations: {
    edges: AniListRelation[] | null;
  } | null;
  characters: {
    pageInfo: {
      hasNextPage: boolean;
    };
    edges: AniListCharacterEdge[] | null;
  } | null;
  recommendations: {
    nodes: AniListRecommendation[] | null;
  } | null;
  externalLinks: AniListExternalLink[] | null;
  streamingEpisodes: AniListStreamingEpisode[] | null;
  rankings: AniListRanking[] | null;
};

export type MediaPageInput = {
  page: number;
  perPage: number;
  search?: string | null;
  genres?: string[] | null;
  season?: Season | null;
  year?: number | null;
  format?: string | null;
  status?: string | null;
  sort?: string | null;
};

const PAGE_INFO = `
  pageInfo {
    currentPage
    hasNextPage
    lastPage
    perPage
    total
  }
`;

const MEDIA_FIELDS = `
fragment MediaFields on Media {
  id
  idMal
  title { romaji english native userPreferred }
  description(asHtml: false)
  coverImage { extraLarge large color }
  bannerImage
  type
  format
  status
  season
  seasonYear
  startDate { year month day }
  episodes
  duration
  averageScore
  meanScore
  popularity
  genres
  isAdult
  nextAiringEpisode { episode airingAt timeUntilAiring }
  trailer { id site thumbnail }
  siteUrl
}
`;

/**
 * One request with aliases keeps the integrated home feed to a single
 * AniList round trip instead of five.
 */
const HOME_QUERY = `
query Home(
  $page: Int!
  $perPage: Int!
  $shelfPerPage: Int!
  $currentSeason: MediaSeason!
  $currentYear: Int!
  $nextSeason: MediaSeason!
  $nextYear: Int!
) {
  trending: Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(type: ANIME, sort: [TRENDING_DESC], isAdult: false) { ...MediaFields }
  }
  popular: Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(type: ANIME, sort: [POPULARITY_DESC], isAdult: false) { ...MediaFields }
  }
  topRated: Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(type: ANIME, sort: [SCORE_DESC], isAdult: false) { ...MediaFields }
  }
  topAiring: Page(page: 1, perPage: $shelfPerPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      status: RELEASING
      season: $currentSeason
      seasonYear: $currentYear
      sort: [POPULARITY_DESC]
      isAdult: false
    ) { ...MediaFields }
  }
  upcoming: Page(page: 1, perPage: $shelfPerPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      status: NOT_YET_RELEASED
      season: $nextSeason
      seasonYear: $nextYear
      sort: [POPULARITY_DESC]
      isAdult: false
    ) { ...MediaFields }
  }
}
${MEDIA_FIELDS}
`;

const MEDIA_PAGE_QUERY = `
query MediaPage(
  $page: Int!
  $perPage: Int!
  $search: String
  $genres: [String]
  $season: MediaSeason
  $year: Int
  $format: MediaFormat
  $status: MediaStatus
  $sort: [MediaSort]
) {
  Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      isAdult: false
      search: $search
      genre_in: $genres
      season: $season
      seasonYear: $year
      format: $format
      status: $status
      sort: $sort
    ) { ...MediaFields }
  }
}
${MEDIA_FIELDS}
`;

const MEDIA_MAL_ID_QUERY = `
query MediaMalId($id: Int!) {
  Media(id: $id, type: ANIME) {
    idMal
  }
}
`;

const MEDIA_BASIC_QUERY = `
query MediaBasic($id: Int!) {
  Media(id: $id, type: ANIME) {
    ...MediaFields
    streamingEpisodes { title thumbnail url site }
  }
}
${MEDIA_FIELDS}
`;

const SUMMARY_MEDIA_FIELDS = `
fragment SummaryMedia on Media {
  id
  idMal
  title { romaji english native userPreferred }
  coverImage { extraLarge large color }
  bannerImage
  type
  format
  status
  episodes
  season
  seasonYear
  startDate { year month day }
  averageScore
  popularity
}
`;

const MEDIA_DETAIL_QUERY = `
query MediaDetail(
  $id: Int!
  $charactersPage: Int!
  $charactersPerPage: Int!
  $recommendationsPerPage: Int!
) {
  Media(id: $id, type: ANIME) {
    ...MediaFields
    synonyms
    endDate { year month day }
    source
    countryOfOrigin
    favourites
    tags {
      id
      name
      description
      category
      rank
      isGeneralSpoiler
      isMediaSpoiler
      isAdult
    }
    studios {
      edges {
        isMain
        node { id name siteUrl }
      }
    }
    relations {
      edges {
        relationType
        node { ...SummaryMedia }
      }
    }
    characters(
      page: $charactersPage
      perPage: $charactersPerPage
      sort: [ROLE, RELEVANCE, ID]
    ) {
      pageInfo { hasNextPage }
      edges {
        role
        node {
          id
          name { full native alternative }
          image { large medium }
          description
          siteUrl
        }
        voiceActors(language: JAPANESE) {
          id
          name { full native }
          image { large }
          languageV2
        }
      }
    }
    recommendations(
      page: 1
      perPage: $recommendationsPerPage
      sort: RATING_DESC
    ) {
      nodes {
        rating
        mediaRecommendation { ...SummaryMedia }
      }
    }
    externalLinks { id url site type }
    streamingEpisodes { title thumbnail url site }
    rankings { rank type allTime season year context }
  }
}
${MEDIA_FIELDS}
${SUMMARY_MEDIA_FIELDS}
`;

type GraphQLResponse<T> = {
  data?: T;
  errors?: Array<{ message: string }>;
};

async function anilist<T>(
  query: string,
  variables: Record<string, unknown>,
  operation: string,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await trackProviderCall("anilist", operation, () =>
      fetch(ANILIST_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "anveshna-server/1.0",
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      }),
    );
  } catch (error) {
    throw new UpstreamError(
      error instanceof Error ? error.message : "AniList request failed",
    );
  } finally {
    clearTimeout(timeout);
  }

  const body = (await response.json().catch(() => null)) as GraphQLResponse<T> | null;

  if (!response.ok || !body) {
    const reason =
      body?.errors?.map((error) => error.message).join(", ") ||
      `AniList responded with ${response.status}`;
    throw new UpstreamError(reason);
  }

  if (body.errors?.length) {
    throw new UpstreamError(body.errors.map((error) => error.message).join(", "));
  }

  if (!body.data) {
    throw new UpstreamError("AniList returned no data");
  }

  return body.data;
}

export async function fetchHomeFeed(
  page: number,
  perPage: number,
): Promise<HomeFeed> {
  const current = currentSeason();
  const next = nextSeason(current);

  const data = await anilist<HomeFeed>(
    HOME_QUERY,
    {
      page,
      perPage,
      shelfPerPage: 6,
      currentSeason: current.season,
      currentYear: current.year,
      nextSeason: next.season,
      nextYear: next.year,
    },
    "home",
  );

  if (
    !data.trending ||
    !data.popular ||
    !data.topRated ||
    !data.topAiring ||
    !data.upcoming
  ) {
    throw new UpstreamError("AniList returned an incomplete home feed");
  }

  return data;
}

export async function fetchMediaPage(input: MediaPageInput): Promise<AniListPage> {
  // AniList filters on an explicit null (for example search: null), so unset
  // variables must be omitted rather than sent as null.
  const variables: Record<string, unknown> = {
    page: input.page,
    perPage: input.perPage,
  };

  if (input.search) variables.search = input.search;
  if (input.genres?.length) variables.genres = input.genres;
  if (input.season) variables.season = input.season;
  if (input.year) variables.year = input.year;
  if (input.format) variables.format = input.format;
  if (input.status) variables.status = input.status;
  if (input.sort) variables.sort = [input.sort];

  const data = await anilist<{ Page: AniListPage | null }>(
    MEDIA_PAGE_QUERY,
    variables,
    "media_page",
  );

  if (!data.Page) {
    throw new UpstreamError("AniList returned an empty page");
  }

  return data.Page;
}

/**
 * Detail needs the MAL id before the full AniList payload has resolved so the
 * MAL scrape can start in parallel. This costs one extra small query per cache
 * miss (about 0.35s against a 0.7s detail query) and saves the whole MAL
 * scrape from running after the detail query instead of alongside it.
 */
export async function fetchMediaMalId(id: number): Promise<number | null> {
  const data = await anilist<{ Media: { idMal: number | null } | null }>(
    MEDIA_MAL_ID_QUERY,
    { id },
    "media_mal_id",
  );

  return data.Media?.idMal ?? null;
}

export async function fetchMediaBasic(id: number): Promise<AniListMediaBasic> {
  const data = await anilist<{ Media: AniListMediaBasic | null }>(
    MEDIA_BASIC_QUERY,
    { id },
    "media_basic",
  );

  if (!data.Media) {
    throw new NotFoundError(`AniList has no anime with id ${id}`);
  }

  return data.Media;
}

export type MediaDetailOptions = {
  charactersPage?: number;
  charactersPerPage?: number;
  recommendationsPerPage?: number;
};

export async function fetchMediaDetail(
  id: number,
  options: MediaDetailOptions = {},
): Promise<AniListMediaDetail> {
  const data = await anilist<{ Media: AniListMediaDetail | null }>(
    MEDIA_DETAIL_QUERY,
    {
      id,
      charactersPage: options.charactersPage ?? 1,
      charactersPerPage: options.charactersPerPage ?? 25,
      recommendationsPerPage: options.recommendationsPerPage ?? 12,
    },
    "media_detail",
  );

  if (!data.Media) {
    throw new NotFoundError(`AniList has no anime with id ${id}`);
  }

  return data.Media;
}
