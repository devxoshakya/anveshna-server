import type {
  AniListDetailMedia,
  AniListMedia,
  AniListRecommendationMedia,
  AniListRelationMedia,
  AniListSummaryMedia,
} from "../services/anilist";
import type {
  AnimeDetail,
  AnimeSummary,
  RelationMedia,
} from "../schemas/detail";
import {
  airedEpisode,
  mapCompactAnime,
  partialDate,
  plainDescription,
  titleOf,
} from "./anime";

const RELATION_TYPES = new Set(["PREQUEL", "SEQUEL"]);

function yearOf(media: {
  seasonYear: number | null;
  startDate: { year: number | null } | null;
}) {
  return media.seasonYear ?? media.startDate?.year ?? null;
}

function mapRelationMedia(media: AniListRelationMedia): RelationMedia {
  const image = media.coverImage?.large ?? null;

  return {
    id: media.id,
    title: titleOf(media),
    image,
    cover: media.bannerImage ?? media.coverImage?.extraLarge ?? image,
    format: media.format ?? null,
    year: yearOf(media),
  };
}

export function mapAnimeSummary(
  media: AniListSummaryMedia | AniListMedia,
): AnimeSummary {
  const image = media.coverImage?.large ?? media.coverImage?.extraLarge ?? null;
  const cover = media.bannerImage ?? media.coverImage?.extraLarge ?? image;
  const score = media.averageScore ?? null;

  return {
    id: media.id,
    alId: media.id,
    malId: media.idMal ?? null,
    title: {
      romaji: media.title?.romaji ?? null,
      english: media.title?.english ?? null,
      native: media.title?.native ?? null,
      userPreferred:
        media.title?.userPreferred ??
        media.title?.english ??
        media.title?.romaji ??
        null,
    },
    image,
    cover,
    coverImage: image,
    color: media.coverImage?.color ?? null,
    type: "ANIME",
    format: media.format ?? null,
    status: media.status ?? null,
    releaseDate: partialDate(media.startDate),
    year: media.seasonYear ?? null,
    season: media.season ?? null,
    totalEpisodes: media.episodes ?? null,
    episodes: media.episodes ?? null,
    rating: score,
    score,
    popularity: media.popularity ?? null,
  };
}

export function mapMediaDetail(media: AniListDetailMedia): AnimeDetail {
  const image = media.coverImage?.large ?? media.coverImage?.extraLarge ?? null;

  return {
    id: media.id,
    malId: media.idMal ?? null,
    title: titleOf(media),
    image,
    cover: media.bannerImage ?? media.coverImage?.extraLarge ?? image,
    description: plainDescription(media.description),
    genres: media.genres ?? [],
    format: media.format ?? null,
    status: media.status ?? null,
    rating: media.averageScore ?? media.meanScore ?? null,
    totalEpisodes: media.episodes ?? null,
    currentEpisode: airedEpisode(media),
    nextAiringEpisode: media.nextAiringEpisode
      ? {
          episode: media.nextAiringEpisode.episode,
          airingAt: media.nextAiringEpisode.airingAt,
          timeUntilAiring: media.nextAiringEpisode.timeUntilAiring,
        }
      : null,
    duration: media.duration ?? null,
    season: media.season ?? null,
    year: media.seasonYear ?? media.startDate?.year ?? null,
    startDate: media.startDate ?? null,
    endDate: media.endDate ?? null,
    countryOfOrigin: media.countryOfOrigin ?? null,
    isAdult: media.isAdult ?? false,
    studios: (media.studios?.edges ?? []).map((edge) => ({
      name: edge.node.name,
    })),
    trailer: media.trailer ? { id: media.trailer.id ?? null } : null,
    siteUrl: media.siteUrl ?? null,
    relations: (media.relations?.edges ?? [])
      .filter(
        (edge) => edge.node && RELATION_TYPES.has(edge.relationType),
      )
      .map((edge) => ({
        relationType: edge.relationType as "PREQUEL" | "SEQUEL",
        media: mapRelationMedia(edge.node),
      })),
    recommendations: (media.recommendations?.nodes ?? [])
      .filter((node) => node.mediaRecommendation)
      .map((node) => ({
        rating: node.rating,
        media: mapCompactAnime(
          node.mediaRecommendation as AniListRecommendationMedia,
        ),
      })),
  };
}
