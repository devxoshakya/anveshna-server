import axios from "axios";
import { trackProviderCall } from "../lib/metrics";
import { cacheGet, cacheSet } from "./cache";

const BASE = "https://api.aniskip.com/v2/skip-times";
const REQUEST_TIMEOUT_MS = 6_000;

export type SkipInterval = {
  start: number;
  end: number;
};

export type SkipTimes = {
  intro: SkipInterval | null;
  outro: SkipInterval | null;
};

type AniSkipResult = {
  interval?: { startTime?: number; endTime?: number };
  skipType?: string;
};

function toInterval(
  result: AniSkipResult | undefined,
): SkipInterval | null {
  const start = result?.interval?.startTime;
  const end = result?.interval?.endTime;
  if (
    typeof start !== "number" ||
    typeof end !== "number" ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start
  ) {
    return null;
  }
  return { start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) };
}

/** Pure mapper so the AniSkip payload shape stays testable without network. */
export function mapSkipTimes(results: AniSkipResult[] | undefined): SkipTimes {
  const list = results ?? [];
  return {
    intro: toInterval(list.find((result) => result.skipType === "op")),
    outro: toInterval(list.find((result) => result.skipType === "ed")),
  };
}

/**
 * AniSkip is the community skip-time database for anime, keyed by MAL ID and
 * episode number. It is provider-independent, so one lookup serves every
 * stream source in the response. Results are cached on the episodes bucket;
 * negative lookups are cached too, otherwise every playback request for a
 * show AniSkip does not cover would hit the API again.
 */
export async function getSkipTimes(
  malId: number | null | undefined,
  episode: number,
): Promise<SkipTimes | null> {
  if (!malId || !Number.isInteger(malId) || malId <= 0) return null;
  if (!Number.isInteger(episode) || episode < 1) return null;

  const cacheKey = `aniskip:${malId}:${episode}`;
  const cached = await cacheGet<{ skip: SkipTimes | null }>(cacheKey);
  if (cached) return cached.skip;

  try {
    const url =
      `${BASE}/${malId}/${episode}?types=op&types=ed&episodeLength=0`;
    const response = await trackProviderCall("aniskip", "skip_times", () =>
      axios.get(url, {
        headers: {
          Accept: "application/json",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        timeout: REQUEST_TIMEOUT_MS,
      }),
    );

    if (!response.data?.found) {
      await cacheSet(cacheKey, { skip: null }, "episodes");
      return null;
    }

    const skip = mapSkipTimes(response.data?.results);
    const hasTimes = Boolean(skip.intro || skip.outro);
    await cacheSet(cacheKey, { skip: hasTimes ? skip : null }, "episodes");
    return hasTimes ? skip : null;
  } catch {
    // Skip times are optional; a failed lookup must never fail a stream.
    return null;
  }
}
