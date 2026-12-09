import { z } from "zod";

export const TitleSchema = z.object({
  english: z.string().nullable(),
  romaji: z.string().nullable(),
  userPreferred: z.string().nullable(),
});

const startDateSchema = z.object({
  year: z.number().int().nullable(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
});

/** Nine fields shared by trending (compact), popular and top rated. */
export const CompactAnimeSchema = z.object({
  id: z.number().int(),
  title: TitleSchema,
  image: z.string().nullable(),
  color: z.string().nullable(),
  format: z.string().nullable(),
  status: z.string().nullable(),
  year: z.number().int().nullable(),
  totalEpisodes: z.number().int().nullable(),
  rating: z.number().int().nullable(),
});

/** Compact plus the six fields the expanded trending card needs. */
export const ExpandedAnimeSchema = CompactAnimeSchema.extend({
  cover: z.string().nullable(),
  currentEpisode: z.number().int().nullable(),
  description: z.string().nullable(),
  genres: z.array(z.string()),
  duration: z.number().int().nullable(),
  season: z.string().nullable(),
});

export const TopAiringAnimeSchema = ExpandedAnimeSchema.omit({ season: true });

export const UpcomingAnimeSchema = z.object({
  id: z.number().int(),
  title: TitleSchema,
  image: z.string().nullable(),
  color: z.string().nullable(),
  format: z.string().nullable(),
  status: z.string().nullable(),
  year: z.number().int().nullable(),
  totalEpisodes: z.number().int().nullable(),
  rating: z.number().int().nullable(),
  season: z.string().nullable(),
  startDate: startDateSchema,
});

export const PaginationSchema = z.object({
  page: z.number().int(),
  perPage: z.number().int(),
  hasNextPage: z.boolean(),
  lastPage: z.number().int(),
  total: z.number().int(),
});

export const HomeResponseSchema = z.object({
  data: z.object({
    topAiring: z.array(TopAiringAnimeSchema).length(6),
    upcoming: z.array(UpcomingAnimeSchema).length(6),
  }),
});

export const CompactAnimeListResponseSchema = z.object({
  data: z.array(CompactAnimeSchema),
  pagination: PaginationSchema,
});

export const ExpandedAnimeListResponseSchema = z.object({
  data: z.array(ExpandedAnimeSchema),
  pagination: PaginationSchema,
});

export const TrendingResponseSchema = z.union([
  CompactAnimeListResponseSchema,
  ExpandedAnimeListResponseSchema,
]);

/**
 * Search keeps the original flat anime shape. It has no projection parameter,
 * so the UI still reads the fields it always has.
 */
export const AnimeSchema = z.object({
  id: z.number().int(),
  alId: z.number().int(),
  malId: z.number().int().nullable(),
  title: z.object({
    romaji: z.string().nullable(),
    english: z.string().nullable(),
    native: z.string().nullable(),
    userPreferred: z.string().nullable(),
  }),
  description: z.string().nullable(),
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
  currentEpisode: z.number().int().nullable(),
  totalEpisodes: z.number().int().nullable(),
  episodes: z.number().int().nullable(),
  rating: z.number().int().nullable(),
  score: z.number().int().nullable(),
  duration: z.number().int().nullable(),
  popularity: z.number().int().nullable(),
  genres: z.array(z.string()),
  trailer: z
    .object({
      id: z.string().nullable(),
      site: z.string().nullable(),
      thumbnail: z.string().nullable(),
    })
    .nullable(),
  siteUrl: z.string().nullable(),
  isAdult: z.boolean(),
});

export const AnimeListResponseSchema = z.object({
  data: z.array(AnimeSchema),
  pagination: PaginationSchema,
});

export type Anime = z.infer<typeof AnimeSchema>;
export type CompactAnime = z.infer<typeof CompactAnimeSchema>;
export type ExpandedAnime = z.infer<typeof ExpandedAnimeSchema>;
export type TopAiringAnime = z.infer<typeof TopAiringAnimeSchema>;
export type UpcomingAnime = z.infer<typeof UpcomingAnimeSchema>;
export type Pagination = z.infer<typeof PaginationSchema>;
