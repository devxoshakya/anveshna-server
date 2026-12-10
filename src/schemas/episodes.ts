import { z } from "zod";
import { AnimeSummarySchema, NextAiringEpisodeSchema } from "./detail";

export const ProviderServersSchema = z.object({
  sub: z.number().int(),
  dub: z.number().int(),
  raw: z.number().int(),
});

export const ProviderAvailabilitySchema = z.object({
  available: z.boolean(),
  episodeId: z.string().nullable(),
  servers: ProviderServersSchema.nullable(),
});

export const EpisodeSchema = z.object({
  number: z.number(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  titles: z.object({
    anikoto: z.string().nullable(),
    megaplay: z.string().nullable(),
  }),
  thumbnail: z.string().nullable(),
  aired: z
    .string()
    .nullable()
    .describe("ISO 8601 air date (YYYY-MM-DD), or null when unknown."),
  duration: z.number().int().nullable(),
  filler: z.boolean(),
  recap: z.boolean(),
  providers: z.object({
    anikoto: ProviderAvailabilitySchema,
    megaplay: ProviderAvailabilitySchema,
  }),
});

export const EpisodeSummarySchema = z.object({
  totalEpisodes: z.number().int().nullable(),
  anikoto: ProviderServersSchema,
  megaplay: ProviderServersSchema,
});

export const EpisodeListResponseSchema = z.object({
  data: z.object({
    provider: z.enum(["anikoto", "megaplay", "all"]),
    probed: z.boolean(),
    anime: AnimeSummarySchema,
    nextAiringEpisode: NextAiringEpisodeSchema.nullable(),
    episodes: z.array(EpisodeSchema),
    summary: EpisodeSummarySchema,
  }),
});

export type EpisodeListResponse = z.infer<typeof EpisodeListResponseSchema>;
