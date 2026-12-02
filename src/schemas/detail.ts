import { z } from "zod";
import { AnimeSchema } from "./anime";

export const TitleSchema = z.object({
  romaji: z.string().nullable(),
  english: z.string().nullable(),
  native: z.string().nullable(),
  userPreferred: z.string().nullable(),
});

export const AnimeSummarySchema = z.object({
  id: z.number().int(),
  alId: z.number().int(),
  malId: z.number().int().nullable(),
  title: TitleSchema,
  image: z.string().nullable(),
  cover: z.string().nullable(),
  coverImage: z.string().nullable(),
  color: z.string().nullable(),
  type: z.literal("ANIME"),
  format: z.string().nullable(),
  status: z.string().nullable(),
  releaseDate: z.string().nullable(),
  year: z.number().int().nullable(),
  season: z.string().nullable(),
  totalEpisodes: z.number().int().nullable(),
  episodes: z.number().int().nullable(),
  rating: z.number().int().nullable(),
  score: z.number().int().nullable(),
  popularity: z.number().int().nullable(),
});

export const TagSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string().nullable(),
  rank: z.number().int().nullable(),
  isGeneralSpoiler: z.boolean(),
  isMediaSpoiler: z.boolean(),
  isAdult: z.boolean(),
});

export const StudioSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  siteUrl: z.string().nullable(),
  isMain: z.boolean(),
});

export const RelationSchema = z.object({
  relationType: z.string(),
  media: AnimeSummarySchema,
});

export const CharacterSchema = z.object({
  id: z.number().int(),
  role: z.string(),
  name: z.object({
    full: z.string().nullable(),
    native: z.string().nullable(),
    alternative: z.array(z.string()),
  }),
  image: z.string().nullable(),
  description: z.string().nullable(),
  siteUrl: z.string().nullable(),
  voiceActors: z.array(
    z.object({
      id: z.number().int(),
      name: z.string().nullable(),
      nativeName: z.string().nullable(),
      image: z.string().nullable(),
      language: z.string().nullable(),
    }),
  ),
});

export const RecommendationSchema = z.object({
  rating: z.number().int(),
  media: AnimeSummarySchema,
});

export const ExternalLinkSchema = z.object({
  id: z.number().int(),
  url: z.string(),
  site: z.string(),
  type: z.string().nullable(),
});

export const StreamingEpisodeSchema = z.object({
  title: z.string(),
  thumbnail: z.string().nullable(),
  url: z.string(),
  site: z.string(),
});

export const RankingSchema = z.object({
  rank: z.number().int(),
  type: z.string(),
  allTime: z.boolean().nullable(),
  season: z.string().nullable(),
  year: z.number().int().nullable(),
  context: z.string(),
});

export const NextAiringEpisodeSchema = z.object({
  episode: z.number().int(),
  airingAt: z.number().int(),
  timeUntilAiring: z.number().int(),
});

export const MalPictureSchema = z.object({
  image: z.string(),
  thumbnail: z.string().nullable(),
});

export const MalEnrichmentSchema = z.object({
  malId: z.number().int(),
  score: z.number().nullable(),
  scoredBy: z.number().int().nullable(),
  pictures: z.array(MalPictureSchema),
});

export const AnimeDetailSchema = AnimeSchema.extend({
  bannerImage: z.string().nullable(),
  endDate: z.string().nullable(),
  source: z.string().nullable(),
  countryOfOrigin: z.string().nullable(),
  favourites: z.number().int().nullable(),
  synonyms: z.array(z.string()),
  tags: z.array(TagSchema),
  studios: z.array(StudioSchema),
  relations: z.array(RelationSchema),
  characters: z.object({
    hasNextPage: z.boolean(),
    items: z.array(CharacterSchema),
  }),
  recommendations: z.array(RecommendationSchema),
  externalLinks: z.array(ExternalLinkSchema),
  streamingEpisodes: z.array(StreamingEpisodeSchema),
  rankings: z.array(RankingSchema),
  nextAiringEpisode: NextAiringEpisodeSchema.nullable(),
  mal: MalEnrichmentSchema.nullable(),
});

export type AnimeDetail = z.infer<typeof AnimeDetailSchema>;
export type AnimeSummary = z.infer<typeof AnimeSummarySchema>;
