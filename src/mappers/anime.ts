import type {
  Anime,
  CompactAnime,
  ExpandedAnime,
  Pagination,
  TopAiringAnime,
  UpcomingAnime,
} from "../schemas/anime";
import type {
  AniListCompactMedia,
  AniListExpandedMedia,
  AniListMedia,
  AniListPageInfo,
  AniListTitle,
  AniListTopAiringMedia,
  AniListUpcomingMedia,
} from "../services/anilist";

export function partialDate(date: AniListMedia["startDate"]): string | null {
  if (!date?.year) return null;

  const month =
    date.month === null ? null : String(date.month).padStart(2, "0");
  if (!month) return String(date.year);

  const day = date.day === null ? null : String(date.day).padStart(2, "0");
  return day ? `${date.year}-${month}-${day}` : `${date.year}-${month}`;
}

/**
 * AniList descriptions are upstream HTML. The API returns plain text so a
 * frontend cannot inject third-party markup by rendering the field.
 */
export function plainDescription(html: string | null): string | null {
  if (!html) return null;

  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return text.length > 0 ? text : null;
}

export function titleOf(
  media: { title: AniListTitle | AniListMedia["title"] },
): CompactAnime["title"] {
  const title = media.title;
  return {
    english: title?.english ?? null,
    romaji: title?.romaji ?? null,
    userPreferred:
      title?.userPreferred ?? title?.english ?? title?.romaji ?? null,
  };
}

function scoreOf(media: { averageScore: number | null; meanScore?: number | null }) {
  return media.averageScore ?? media.meanScore ?? null;
}

export function airedEpisode(media: {
  status: string | null;
  episodes: number | null;
  nextAiringEpisode: { episode: number } | null;
}): number | null {
  const lastAired = media.nextAiringEpisode
    ? media.nextAiringEpisode.episode - 1
    : null;

  if (lastAired && lastAired > 0) return lastAired;
  return media.status === "FINISHED" ? media.episodes : null;
}

function yearOf(media: AniListCompactMedia): number | null {
  return media.seasonYear ?? media.startDate?.year ?? null;
}

export function mapCompactAnime(media: AniListCompactMedia): CompactAnime {
  return {
    id: media.id,
    title: titleOf(media),
    image: media.coverImage?.large ?? null,
    color: media.coverImage?.color ?? null,
    format: media.format ?? null,
    status: media.status ?? null,
    year: yearOf(media),
    totalEpisodes: media.episodes ?? null,
    rating: media.averageScore ?? null,
  };
}

export function mapExpandedAnime(media: AniListExpandedMedia): ExpandedAnime {
  const compact = mapCompactAnime(media);
  const image = compact.image;

  return {
    ...compact,
    cover: media.bannerImage ?? image,
    currentEpisode: airedEpisode(media),
    description: plainDescription(media.description),
    genres: media.genres ?? [],
    duration: media.duration ?? null,
    season: media.season ?? null,
  };
}

export function mapTopAiringAnime(
  media: AniListTopAiringMedia,
): TopAiringAnime {
  const compact = mapCompactAnime(media);

  return {
    ...compact,
    cover: media.bannerImage ?? compact.image,
    currentEpisode: airedEpisode(media),
    description: plainDescription(media.description),
    genres: media.genres ?? [],
    duration: media.duration ?? null,
  };
}

export function mapUpcomingAnime(
  media: AniListUpcomingMedia,
): UpcomingAnime {
  const compact = mapCompactAnime(media);

  return {
    ...compact,
    season: media.season ?? null,
    startDate: media.startDate ?? { year: null, month: null, day: null },
  };
}

export function mapAnime(media: AniListMedia): Anime {
  const title = media.title;
  const image = media.coverImage?.large ?? media.coverImage?.extraLarge ?? null;
  const cover =
    media.bannerImage ?? media.coverImage?.extraLarge ?? image;
  const score = scoreOf(media);

  return {
    id: media.id,
    alId: media.id,
    malId: media.idMal ?? null,
    title: {
      romaji: title?.romaji ?? null,
      english: title?.english ?? null,
      native: title?.native ?? null,
      userPreferred:
        title?.userPreferred ?? title?.english ?? title?.romaji ?? null,
    },
    description: plainDescription(media.description),
    image,
    cover,
    coverImage: image,
    color: media.coverImage?.color ?? null,
    type: "ANIME",
    format: media.format ?? null,
    status: media.status ?? null,
    releaseDate: partialDate(media.startDate),
    year: media.seasonYear ?? media.startDate?.year ?? null,
    season: media.season ?? null,
    currentEpisode: airedEpisode(media),
    totalEpisodes: media.episodes ?? null,
    episodes: media.episodes ?? null,
    rating: score,
    score,
    duration: media.duration ?? null,
    popularity: media.popularity ?? null,
    genres: media.genres ?? [],
    trailer: media.trailer
      ? {
          id: media.trailer.id ?? null,
          site: media.trailer.site ?? null,
          thumbnail: media.trailer.thumbnail ?? null,
        }
      : null,
    siteUrl: media.siteUrl ?? null,
    isAdult: media.isAdult ?? false,
  };
}

export function toPagination(pageInfo: AniListPageInfo): Pagination {
  return {
    page: pageInfo.currentPage,
    perPage: pageInfo.perPage,
    hasNextPage: pageInfo.hasNextPage,
    lastPage: pageInfo.lastPage,
    total: pageInfo.total,
  };
}
