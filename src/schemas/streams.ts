import { z } from "zod";
import { AnimeSummarySchema } from "./detail";

export const StreamTypeSchema = z.enum(["sub", "dub", "raw", "all"]);
export const ProviderNameSchema = z.enum(["anikoto", "megaplay"]);

export const SubtitleSchema = z.object({
  lang: z.string(),
  label: z.string(),
  url: z.string(),
  proxyUrl: z.string(),
  default: z.boolean(),
});

export const AudioTrackSchema = z.object({
  lang: z.string(),
  name: z.string(),
  url: z.string(),
  proxyUrl: z.string(),
  default: z.boolean(),
});

export const QualitySchema = z.object({
  label: z.string(),
  url: z.string(),
  proxyUrl: z.string(),
  bandwidth: z.number().int().nullable(),
  resolution: z.string().nullable(),
});

export const StreamSourceSchema = z.object({
  provider: ProviderNameSchema,
  server: z.string(),
  type: z.enum(["sub", "dub", "raw"]),
  playbackMode: z.enum(["hls", "iframe", "mp4"]),
  embedUrl: z.string().nullable(),
  m3u8: z.string().nullable(),
  hlsProxyUrl: z.string().nullable(),
  mp4: z.string().nullable(),
  mp4ProxyUrl: z.string().nullable(),
  referer: z.string().nullable(),
  subtitles: z.array(SubtitleSchema),
  audioTracks: z.array(AudioTrackSchema),
  qualities: z.array(QualitySchema),
  availableServers: z.array(z.string()),
  note: z.string().nullable(),
});

export const SkipIntervalSchema = z.object({
  start: z.number(),
  end: z.number(),
});

export const SkipTimesSchema = z.object({
  intro: SkipIntervalSchema.nullable(),
  outro: SkipIntervalSchema.nullable(),
});

export const StreamFailureSchema = z.object({
  provider: ProviderNameSchema,
  server: z.string(),
  error: z.string(),
});

export const ProviderResultSchema = z.object({
  provider: ProviderNameSchema,
  available: z.boolean(),
  error: z.string().nullable(),
});

export const StreamResponseSchema = z.object({
  data: z.object({
    provider: z.enum(["anikoto", "megaplay", "all"]),
    anime: AnimeSummarySchema,
    episode: z.number(),
    type: StreamTypeSchema,
    skip: SkipTimesSchema,
    sources: z.array(StreamSourceSchema),
    failures: z.array(StreamFailureSchema),
    providers: z.array(ProviderResultSchema),
  }),
});

export type StreamSource = z.infer<typeof StreamSourceSchema>;
export type SkipTimes = z.infer<typeof SkipTimesSchema>;
export type StreamFailure = z.infer<typeof StreamFailureSchema>;
export type ProviderResult = z.infer<typeof ProviderResultSchema>;
export type StreamResponse = z.infer<typeof StreamResponseSchema>;
