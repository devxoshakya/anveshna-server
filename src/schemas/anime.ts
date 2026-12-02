import { z } from "zod";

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

export const PaginationSchema = z.object({
  page: z.number().int(),
  perPage: z.number().int(),
  hasNextPage: z.boolean(),
  lastPage: z.number().int(),
  total: z.number().int(),
});

export const HomeShelfSchema = z.object({
  trending: z.array(AnimeSchema),
  popular: z.array(AnimeSchema),
  topRated: z.array(AnimeSchema),
  topAiring: z.array(AnimeSchema),
  upcoming: z.array(AnimeSchema),
});

export const HomeResponseSchema = z.object({
  data: HomeShelfSchema,
  pagination: PaginationSchema,
});

export const AnimeListResponseSchema = z.object({
  data: z.array(AnimeSchema),
  pagination: PaginationSchema,
});

export type Anime = z.infer<typeof AnimeSchema>;
export type Pagination = z.infer<typeof PaginationSchema>;
