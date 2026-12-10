import { recordProviderRetry, trackProviderCall } from "../lib/metrics";
import type { Season } from "../utils/season";

const ANILIST_URL = "https://graphql.anilist.co";
const REQUEST_TIMEOUT_MS = 10_000;
/** Rate limits and gateway errors say nothing about the media itself. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 2;
/** A longer wait than this is not worth holding the request for. */
const RETRY_MAX_DELAY_MS = 2_000;
const RETRY_BASE_DELAY_MS = 400;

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

export type AniListTitle = {
  english: string | null;
  romaji: string | null;
  userPreferred: string | null;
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

/** Selection used by the compact listing endpoints. */
export type AniListCompactMedia = {
  id: number;
  title: AniListTitle;
  coverImage: {
    large: string | null;
    color: string | null;
  } | null;
  format: string | null;
  status: string | null;
  seasonYear: number | null;
  startDate: AniListDate;
  episodes: number | null;
  averageScore: number | null;
};

/** Compact plus the fields the expanded trending card renders. */
export type AniListExpandedMedia = AniListCompactMedia & {
  bannerImage: string | null;
  description: string | null;
  genres: string[] | null;
  duration: number | null;
  season: string | null;
  nextAiringEpisode: {
    episode: number;
  } | null;
};

export type AniListTopAiringMedia = Omit<AniListExpandedMedia, "season">;

export type AniListUpcomingMedia = AniListCompactMedia & {
  season: string | null;
};

export type AniListRelationMedia = {
  id: number;
  title: AniListTitle;
  coverImage: {
    large: string | null;
    extraLarge: string | null;
  } | null;
  bannerImage: string | null;
  format: string | null;
  seasonYear: number | null;
  startDate: AniListDate;
};

export type AniListRecommendationMedia = {
  id: number;
  title: AniListTitle;
  coverImage: {
    large: string | null;
    color: string | null;
  } | null;
  format: string | null;
  status: string | null;
  seasonYear: number | null;
  startDate: AniListDate;
  episodes: number | null;
  averageScore: number | null;
};

export type AniListDetailMedia = {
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
  format: string | null;
  status: string | null;
  season: string | null;
  seasonYear: number | null;
  startDate: AniListDate;
  endDate: AniListDate;
  episodes: number | null;
  duration: number | null;
  averageScore: number | null;
  meanScore: number | null;
  genres: string[] | null;
  isAdult: boolean | null;
  countryOfOrigin: string | null;
  siteUrl: string | null;
  nextAiringEpisode: {
    episode: number;
    airingAt: number;
    timeUntilAiring: number;
  } | null;
  studios: {
    edges: Array<{ node: { name: string } }> | null;
  } | null;
  trailer: {
    id: string | null;
  } | null;
  relations: {
    edges: Array<{
      relationType: string;
      node: AniListRelationMedia;
    }> | null;
  } | null;
  recommendations: {
    nodes: Array<{
      rating: number;
      mediaRecommendation: AniListRecommendationMedia | null;
    }> | null;
  } | null;
};

export type AniListPageInfo = {
  currentPage: number;
  hasNextPage: boolean;
  lastPage: number;
  perPage: number;
  total: number;
};

export type AniListPageOf<T> = {
  pageInfo: AniListPageInfo;
  media: T[] | null;
};

export type AniListPage = AniListPageOf<AniListMedia>;
export type AniListCompactPage = AniListPageOf<AniListCompactMedia>;
export type AniListExpandedPage = AniListPageOf<AniListExpandedMedia>;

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

export type AniListMediaBasic = AniListMedia & {
  streamingEpisodes: Array<{
    title: string;
    thumbnail: string | null;
    url: string;
    site: string;
  }> | null;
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

const COMPACT_FIELDS = `
fragment CompactMedia on Media {
  id
  title { english romaji userPreferred }
  coverImage { large color }
  format
  status
  seasonYear
  startDate { year }
  episodes
  averageScore
}
`;

const EXPANDED_FIELDS = `
fragment ExpandedMedia on Media {
  ...CompactMedia
  bannerImage
  description(asHtml: false)
  genres
  duration
  season
  nextAiringEpisode { episode }
}
`;

const TOP_AIRING_QUERY = `
query TopAiring($perPage: Int!) {
  Page(page: 1, perPage: $perPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      status: RELEASING
      sort: [POPULARITY_DESC]
      isAdult: false
    ) {
      id
      title { english romaji userPreferred }
      coverImage { large color }
      bannerImage
      format
      status
      seasonYear
      startDate { year }
      episodes
      averageScore
      description(asHtml: false)
      genres
      duration
      nextAiringEpisode { episode }
    }
  }
}
`;

const UPCOMING_QUERY = `
query Upcoming($perPage: Int!, $season: MediaSeason!, $year: Int!) {
  Page(page: 1, perPage: $perPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      status: NOT_YET_RELEASED
      season: $season
      seasonYear: $year
      sort: [POPULARITY_DESC]
      isAdult: false
    ) {
      id
      title { english romaji userPreferred }
      coverImage { large color }
      format
      status
      season
      seasonYear
      startDate { year month day }
      episodes
      averageScore
    }
  }
}
`;

const TRENDING_COMPACT_QUERY = `
query TrendingCompact(
  $page: Int!
  $perPage: Int!
  $season: MediaSeason!
  $year: Int!
) {
  Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      season: $season
      seasonYear: $year
      sort: [TRENDING_DESC]
      isAdult: false
    ) { ...CompactMedia }
  }
}
${COMPACT_FIELDS}
`;

const TRENDING_EXPANDED_QUERY = `
query TrendingExpanded(
  $page: Int!
  $perPage: Int!
  $season: MediaSeason!
  $year: Int!
) {
  Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(
      type: ANIME
      season: $season
      seasonYear: $year
      sort: [TRENDING_DESC]
      isAdult: false
    ) { ...ExpandedMedia }
  }
}
${COMPACT_FIELDS}
${EXPANDED_FIELDS}
`;

const POPULAR_QUERY = `
query Popular($page: Int!, $perPage: Int!) {
  Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(type: ANIME, sort: [POPULARITY_DESC], isAdult: false) {
      ...CompactMedia
    }
  }
}
${COMPACT_FIELDS}
`;

const TOP_RATED_QUERY = `
query TopRated($page: Int!, $perPage: Int!) {
  Page(page: $page, perPage: $perPage) {
    ${PAGE_INFO}
    media(type: ANIME, sort: [SCORE_DESC], isAdult: false) {
      ...CompactMedia
    }
  }
}
${COMPACT_FIELDS}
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
    ) {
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
  }
}
`;

const MEDIA_BASIC_QUERY = `
query MediaBasic($id: Int!) {
  Media(id: $id, type: ANIME) {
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
    streamingEpisodes { title thumbnail url site }
  }
}
`;

const MEDIA_DETAIL_QUERY = `
query MediaDetail($id: Int!) {
  Media(id: $id, type: ANIME) {
    id
    idMal
    title { english romaji userPreferred }
    description(asHtml: false)
    coverImage { extraLarge large color }
    bannerImage
    format
    status
    season
    seasonYear
    startDate { year month day }
    endDate { year month day }
    episodes
    duration
    averageScore
    meanScore
    genres
    isAdult
    countryOfOrigin
    siteUrl
    nextAiringEpisode { episode airingAt timeUntilAiring }
    studios {
      edges {
        node { name }
      }
    }
    trailer { id }
    relations {
      edges {
        relationType
        node {
          id
          title { english romaji userPreferred }
          coverImage { large extraLarge }
          bannerImage
          format
          seasonYear
          startDate { year }
        }
      }
    }
    recommendations(page: 1, perPage: 12, sort: RATING_DESC) {
      nodes {
        rating
        mediaRecommendation {
          id
          title { english romaji userPreferred }
          coverImage { large color }
          format
          status
          seasonYear
          startDate { year }
          episodes
          averageScore
        }
      }
    }
  }
}
`;

type GraphQLResponse<T> = {
  data?: T;
  errors?: Array<{ message: string }>;
};

/**
 * Wait before retrying a failed AniList request. `Retry-After` wins when it is
 * a short wait; AniList's minutely limit can ask for a minute, which is longer
 * than a client should wait, so the request fails with a 502 instead.
 */
function retryDelayMs(response: Response, attempt: number): number | null {
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    const date = Date.parse(header);
    const waitMs = Number.isFinite(seconds)
      ? seconds * 1_000
      : Number.isFinite(date)
        ? date - Date.now()
        : Number.NaN;
    if (Number.isFinite(waitMs)) {
      return waitMs <= RETRY_MAX_DELAY_MS ? Math.max(waitMs, 0) : null;
    }
  }
  return RETRY_BASE_DELAY_MS * attempt;
}

async function requestAniList(
  query: string,
  variables: Record<string, unknown>,
  operation: string,
): Promise<Response> {
  const deadline = Date.now() + REQUEST_TIMEOUT_MS;

  for (let attempt = 1; ; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Math.max(deadline - Date.now(), 1),
    );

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

    const delay =
      attempt < MAX_ATTEMPTS && RETRYABLE_STATUS.has(response.status)
        ? retryDelayMs(response, attempt)
        : null;
    if (delay === null || Date.now() + delay >= deadline) return response;

    recordProviderRetry(
      "anilist",
      response.status === 429 ? "rate_limited" : "server_error",
    );
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

async function anilist<T>(
  query: string,
  variables: Record<string, unknown>,
  operation: string,
): Promise<T> {
  const response = await requestAniList(query, variables, operation);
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

function requirePage<T>(page: AniListPageOf<T> | null, operation: string) {
  if (!page) {
    throw new UpstreamError(`AniList returned an empty page for ${operation}`);
  }
  return page;
}

export async function fetchTopAiring(): Promise<AniListPageOf<AniListTopAiringMedia>> {
  const data = await anilist<{
    Page: AniListPageOf<AniListTopAiringMedia> | null;
  }>(TOP_AIRING_QUERY, { perPage: 6 }, "top_airing");

  return requirePage(data.Page, "top airing");
}

export async function fetchUpcoming(
  season: Season,
  year: number,
): Promise<AniListPageOf<AniListUpcomingMedia>> {
  const data = await anilist<{
    Page: AniListPageOf<AniListUpcomingMedia> | null;
  }>(UPCOMING_QUERY, { perPage: 6, season, year }, "upcoming");

  return requirePage(data.Page, "upcoming");
}

export async function fetchTrendingCompact(input: {
  page: number;
  perPage: number;
  season: Season;
  year: number;
}): Promise<AniListCompactPage> {
  const data = await anilist<{ Page: AniListCompactPage | null }>(
    TRENDING_COMPACT_QUERY,
    input,
    "trending_compact",
  );

  return requirePage(data.Page, "compact trending");
}

export async function fetchTrendingExpanded(input: {
  page: number;
  perPage: number;
  season: Season;
  year: number;
}): Promise<AniListExpandedPage> {
  const data = await anilist<{ Page: AniListExpandedPage | null }>(
    TRENDING_EXPANDED_QUERY,
    input,
    "trending_expanded",
  );

  return requirePage(data.Page, "expanded trending");
}

export async function fetchPopular(
  page: number,
  perPage: number,
): Promise<AniListCompactPage> {
  const data = await anilist<{ Page: AniListCompactPage | null }>(
    POPULAR_QUERY,
    { page, perPage },
    "popular",
  );

  return requirePage(data.Page, "popular");
}

export async function fetchTopRated(
  page: number,
  perPage: number,
): Promise<AniListCompactPage> {
  const data = await anilist<{ Page: AniListCompactPage | null }>(
    TOP_RATED_QUERY,
    { page, perPage },
    "top_rated",
  );

  return requirePage(data.Page, "top rated");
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

export async function fetchMediaDetail(id: number): Promise<AniListDetailMedia> {
  const data = await anilist<{ Media: AniListDetailMedia | null }>(
    MEDIA_DETAIL_QUERY,
    { id },
    "media_detail",
  );

  if (!data.Media) {
    throw new NotFoundError(`AniList has no anime with id ${id}`);
  }

  return data.Media;
}
