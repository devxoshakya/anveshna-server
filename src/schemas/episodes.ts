import { z } from "zod";
import { AnimeSummarySchema } from "./detail";

export const ProviderServersSchema = z.object({
  sub: z.number().int(),
  dub: z.number().int(),
  raw: z.number().int(),
});

export const ProviderAvailabilitySchema = z.object({
  available: z.boolean(),
  episodeId: z.string().nullable(),
  servers: ProviderServersSchema.nullable(),
  dubGroups: z.array(z.string()),
});

export const EpisodeSchema = z.object({
  number: z.number(),
  title: z.string().nullable(),
  titles: z.object({
    anikoto: z.string().nullable(),
    desidub: z.string().nullable(),
    megaplay: z.string().nullable(),
  }),
  thumbnail: z.string().nullable(),
  aired: z.string().nullable(),
  duration: z.number().int().nullable(),
  filler: z.boolean(),
  recap: z.boolean(),
  providers: z.object({
    anikoto: ProviderAvailabilitySchema,
    megaplay: ProviderAvailabilitySchema,
    desidub: ProviderAvailabilitySchema,
  }),
});

export const EpisodeSummarySchema = z.object({
  totalEpisodes: z.number().int().nullable(),
  anikoto: ProviderServersSchema,
  megaplay: ProviderServersSchema,
  desidub: ProviderServersSchema,
});

export const EpisodeListResponseSchema = z.object({
  data: z.object({
    provider: z.enum(["anikoto", "megaplay", "desidub", "all"]),
    probed: z.boolean(),
    anime: AnimeSummarySchema,
    episodes: z.array(EpisodeSchema),
    summary: EpisodeSummarySchema,
  }),
});

export type EpisodeListResponse = z.infer<typeof EpisodeListResponseSchema>;
