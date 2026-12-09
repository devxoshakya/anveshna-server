import { z } from "zod";
import { SEASONS } from "../utils/season";

export const seasonSchema = z.enum(SEASONS);

export const mediaFormatSchema = z.enum([
  "TV",
  "TV_SHORT",
  "MOVIE",
  "SPECIAL",
  "OVA",
  "ONA",
  "MUSIC",
]);

export const mediaStatusSchema = z.enum([
  "FINISHED",
  "RELEASING",
  "NOT_YET_RELEASED",
  "CANCELLED",
  "HIATUS",
]);

export const mediaSortSchema = z.enum([
  "TRENDING_DESC",
  "POPULARITY_DESC",
  "SCORE_DESC",
  "START_DATE_DESC",
  "FAVOURITES_DESC",
  "TITLE_ROMAJI",
  "TITLE_ENGLISH",
]);

const pageParam = z.coerce
  .number()
  .int()
  .min(1)
  .default(1)
  .describe("Page number, starting at 1.");

const perPageBase = z.coerce
  .number()
  .int()
  .min(1)
  .max(50)
  .describe("Items per page (1-50).");

const perPageParam = (fallback: number) =>
  perPageBase.default(fallback).describe(`Items per page (1-50). Defaults to ${fallback}.`);

const yearParam = z.coerce
  .number()
  .int()
  .min(1940)
  .max(2100)
  .describe("Season year, for example 2026.");

export const trendingQuerySchema = z.object({
  view: z
    .enum(["compact", "expanded"])
    .optional()
    .describe(
      "Response projection. compact returns 9 fields, expanded returns 15. Defaults to expanded.",
    ),
  page: pageParam,
  perPage: perPageBase
    .optional()
    .describe(
      "Items per page (1-50). Defaults to 24 for compact and 21 for expanded.",
    ),
  season: seasonSchema
    .optional()
    .describe("Season to browse. Defaults to the current UTC season."),
  year: yearParam.optional(),
});

export const listingQuerySchema = z.object({
  page: pageParam,
  perPage: perPageParam(24),
});

export const searchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("Title search text."),
  page: pageParam,
  perPage: perPageParam(17),
  genres: z
    .string()
    .trim()
    .max(300)
    .optional()
    .describe("Comma-separated AniList genres, for example Action,Fantasy."),
  season: seasonSchema.optional(),
  year: yearParam.optional(),
  format: mediaFormatSchema.optional(),
  status: mediaStatusSchema.optional(),
  sort: mediaSortSchema
    .default("POPULARITY_DESC")
    .describe("AniList sort order. Defaults to POPULARITY_DESC."),
});

export const animeIdParamSchema = z.object({
  id: z.coerce
    .number()
    .int()
    .min(1)
    .describe("AniList media ID, for example 154587."),
});

export const episodeParamSchema = z.object({
  id: z.coerce
    .number()
    .int()
    .min(1)
    .describe("AniList media ID, for example 154587."),
  ep: z.coerce
    .number()
    .positive()
    .describe("Episode number. Decimals are allowed for specials."),
});

export const providerFilterSchema = z.enum(["anikoto", "megaplay", "all"]);

const probeParam = z
  .enum(["true", "false"])
  .default("true")
  .transform((value) => value === "true")
  .describe(
    "Probe Anikoto server lists. MegaPlay sub/dub availability is always checked. Defaults to true; set false to skip the optional provider probes.",
  );

export const episodeQuerySchema = z.object({
  provider: providerFilterSchema
    .default("megaplay")
    .describe(
      "Extra provider availability to merge. The episode list itself is always MegaPlay-based. Defaults to megaplay; pass all to aggregate every provider.",
    ),
  probe: probeParam,
});

export const streamQuerySchema = z.object({
  type: z
    .enum(["sub", "dub", "raw", "all"])
    .default("sub")
    .describe("Audio track type. Defaults to sub."),
  provider: providerFilterSchema
    .default("anikoto")
    .describe(
      "Provider to resolve. Defaults to anikoto; pass all to aggregate every provider.",
    ),
});

export const proxyQuerySchema = z.object({
  url: z.string().url().describe("Absolute upstream URL."),
  ref: z
    .string()
    .url()
    .optional()
    .describe("Optional upstream Referer."),
});

export const proxyVideoQuerySchema = z.object({
  url: z.string().url().describe("Absolute upstream video URL."),
  ref: z
    .string()
    .url()
    .optional()
    .describe("Optional upstream Referer."),
});

export type TrendingQuery = z.infer<typeof trendingQuerySchema>;
export type ListingQuery = z.infer<typeof listingQuerySchema>;
export type SearchQuery = z.infer<typeof searchQuerySchema>;
export type EpisodeQuery = z.infer<typeof episodeQuerySchema>;
export type StreamQuery = z.infer<typeof streamQuerySchema>;
export type EpisodeParams = z.infer<typeof episodeParamSchema>;
export type ProviderFilter = z.infer<typeof providerFilterSchema>;
