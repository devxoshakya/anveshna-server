import type {
  AniListCharacter,
  AniListMedia,
  AniListMediaDetail,
  AniListSummaryMedia,
  AniListVoiceActor,
} from "../services/anilist";
import type { MalEnrichment } from "../providers/mal";
import type { AnimeDetail, AnimeSummary } from "../schemas/detail";
import { mapAnime, partialDate } from "./anime";

function titleOf(media: AniListSummaryMedia | AniListMedia): AnimeSummary["title"] {
  return {
    romaji: media.title?.romaji ?? null,
    english: media.title?.english ?? null,
    native: media.title?.native ?? null,
    userPreferred:
      media.title?.userPreferred ??
      media.title?.english ??
      media.title?.romaji ??
      null,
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
    title: titleOf(media),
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

function mapCharacter(character: AniListCharacter) {
  return {
    id: character.id,
    name: {
      full: character.name?.full ?? null,
      native: character.name?.native ?? null,
      alternative: character.name?.alternative ?? [],
    },
    image: character.image?.large ?? character.image?.medium ?? null,
    description: character.description ?? null,
    siteUrl: character.siteUrl ?? null,
  };
}

function mapVoiceActor(actor: AniListVoiceActor) {
  return {
    id: actor.id,
    name: actor.name?.full ?? null,
    nativeName: actor.name?.native ?? null,
    image: actor.image?.large ?? null,
    language: actor.languageV2 ?? null,
  };
}

export function mapMediaDetail(
  media: AniListMediaDetail,
  mal: MalEnrichment | null,
): AnimeDetail {
  const base = mapAnime(media);

  return {
    ...base,
    bannerImage: media.bannerImage ?? null,
    endDate: partialDate(media.endDate),
    source: media.source ?? null,
    countryOfOrigin: media.countryOfOrigin ?? null,
    favourites: media.favourites ?? null,
    synonyms: media.synonyms ?? [],
    tags: (media.tags ?? []).map((tag) => ({
      id: tag.id,
      name: tag.name,
      description: tag.description ?? null,
      category: tag.category ?? null,
      rank: tag.rank ?? null,
      isGeneralSpoiler: tag.isGeneralSpoiler ?? false,
      isMediaSpoiler: tag.isMediaSpoiler ?? false,
      isAdult: tag.isAdult ?? false,
    })),
    studios: (media.studios?.edges ?? []).map((edge) => ({
      id: edge.node.id,
      name: edge.node.name,
      siteUrl: edge.node.siteUrl ?? null,
      isMain: edge.isMain,
    })),
    relations: (media.relations?.edges ?? [])
      .filter((edge) => edge.node)
      .map((edge) => ({
        relationType: edge.relationType,
        media: mapAnimeSummary(edge.node),
      })),
    characters: {
      hasNextPage: media.characters?.pageInfo?.hasNextPage ?? false,
      items: (media.characters?.edges ?? []).map((edge) => ({
        ...mapCharacter(edge.node),
        role: edge.role,
        voiceActors: (edge.voiceActors ?? []).map(mapVoiceActor),
      })),
    },
    recommendations: (media.recommendations?.nodes ?? [])
      .filter((node) => node.mediaRecommendation)
      .map((node) => ({
        rating: node.rating,
        media: mapAnimeSummary(node.mediaRecommendation as AniListSummaryMedia),
      })),
    externalLinks: (media.externalLinks ?? []).map((link) => ({
      id: link.id,
      url: link.url,
      site: link.site,
      type: link.type ?? null,
    })),
    streamingEpisodes: (media.streamingEpisodes ?? [])
      .filter((episode) => episode.url)
      .map((episode) => ({
        title: episode.title,
        thumbnail: episode.thumbnail ?? null,
        url: episode.url,
        site: episode.site,
      })),
    rankings: (media.rankings ?? []).map((ranking) => ({
      rank: ranking.rank,
      type: ranking.type,
      allTime: ranking.allTime ?? null,
      season: ranking.season ?? null,
      year: ranking.year ?? null,
      context: ranking.context,
    })),
    nextAiringEpisode: media.nextAiringEpisode
      ? {
          episode: media.nextAiringEpisode.episode,
          airingAt: media.nextAiringEpisode.airingAt,
          timeUntilAiring: media.nextAiringEpisode.timeUntilAiring,
        }
      : null,
    mal: mal
      ? {
          malId: mal.malId,
          score: mal.score,
          scoredBy: mal.scoredBy,
          pictures: mal.pictures,
        }
      : null,
  };
}
