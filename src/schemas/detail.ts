import { z } from "zod";
import { CompactAnimeSchema, TitleSchema } from "./anime";

export { TitleSchema };

const dateSchema = z.object({
  year: z.number().int().nullable(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
});

export const NextAiringEpisodeSchema = z.object({
  episode: z.number().int(),
  airingAt: z
    .number()
    .int()
    .describe("Unix seconds of the next broadcast."),
  timeUntilAiring: z
    .number()
    .int()
    .describe("Seconds until the next broadcast, recomputed on every response."),
});

/**
 * Episode and stream responses still describe the anime with the original flat
 * summary shape.
 */
export const AnimeSummarySchema = z.object({
  id: z.number().int(),
  alId: z.number().int(),
  malId: z.number().int().nullable(),
  title: z.object({
    romaji: z.string().nullable(),
    english: z.string().nullable(),
    native: z.string().nullable(),
    userPreferred: z.string().nullable(),
  }),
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

export const RelationMediaSchema = z.object({
  id: z.number().int(),
  title: TitleSchema,
  image: z.string().nullable(),
  cover: z.string().nullable(),
  format: z.string().nullable(),
  year: z.number().int().nullable(),
});

export const RelationSchema = z.object({
  relationType: z.enum(["PREQUEL", "SEQUEL"]),
  media: RelationMediaSchema,
});

export const RecommendationMediaSchema = CompactAnimeSchema;

export const RecommendationSchema = z.object({
  rating: z.number().int(),
  media: RecommendationMediaSchema,
});

export const AnimeDetailSchema = z.object({
  id: z.number().int(),
  malId: z.number().int().nullable(),
  title: TitleSchema,
  image: z.string().nullable(),
  cover: z.string().nullable(),
  description: z.string().nullable(),
  genres: z.array(z.string()),
  format: z.string().nullable(),
  status: z.string().nullable(),
  rating: z.number().int().nullable(),
  totalEpisodes: z.number().int().nullable(),
  currentEpisode: z.number().int().nullable(),
  nextAiringEpisode: NextAiringEpisodeSchema.nullable(),
  duration: z.number().int().nullable(),
  season: z.string().nullable(),
  year: z.number().int().nullable(),
  startDate: dateSchema.nullable(),
  endDate: dateSchema.nullable(),
  countryOfOrigin: z.string().nullable(),
  isAdult: z.boolean(),
  studios: z.array(z.object({ name: z.string() })),
  trailer: z.object({ id: z.string().nullable() }).nullable(),
  siteUrl: z.string().nullable(),
  relations: z.array(RelationSchema),
  recommendations: z.array(RecommendationSchema),
});

export type AnimeDetail = z.infer<typeof AnimeDetailSchema>;
export type AnimeSummary = z.infer<typeof AnimeSummarySchema>;
export type RelationMedia = z.infer<typeof RelationMediaSchema>;
export type RecommendationMedia = z.infer<typeof RecommendationMediaSchema>;
