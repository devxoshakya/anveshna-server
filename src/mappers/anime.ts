import type { Anime, Pagination } from "../schemas/anime";
import type { AniListMedia, AniListPageInfo } from "../services/anilist";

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
function plainDescription(html: string | null): string | null {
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

export function mapAnime(media: AniListMedia): Anime {
  const title = media.title;
  const image = media.coverImage?.large ?? media.coverImage?.extraLarge ?? null;
  const cover =
    media.bannerImage ?? media.coverImage?.extraLarge ?? image;
  const score = media.averageScore ?? media.meanScore ?? null;

  const lastAiredEpisode = media.nextAiringEpisode
    ? media.nextAiringEpisode.episode - 1
    : null;
  const currentEpisode =
    lastAiredEpisode && lastAiredEpisode > 0
      ? lastAiredEpisode
      : media.status === "FINISHED"
        ? media.episodes
        : null;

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
    currentEpisode,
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
