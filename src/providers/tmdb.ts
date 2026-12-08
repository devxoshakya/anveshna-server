import axios from "axios";
import {
  providerOperation,
  recordProviderRetry,
  trackProviderCall,
} from "../lib/metrics";
import { cacheGet, cacheSet } from "./cache";

/**
 * Episode metadata only. TMDB is used because it is the one free source that
 * carries a written overview, an air date and a high-resolution still for the
 * same episode. AniList has no episode description and MAL has no episode
 * artwork, so TMDB is the primary enrichment source; callers still fall back
 * to MAL and AniList when no key is configured or the show is not on TMDB.
 */

const BASE = "https://api.themoviedb.org/3";
const IMAGE_BASE = "https://image.tmdb.org/t/p";
const REQUEST_TIMEOUT_MS = 8_000;
const REQUEST_DEADLINE_MS = 6_000;
const ANIMATION_GENRE_ID = 16;
/** Rate limits and gateway errors say nothing about the episode itself. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 2;
const RETRY_BASE_DELAY_MS = 150;
const RETRY_MAX_DELAY_MS = 2_000;

type TmdbShow = { id: number; name: string };
export type TmdbSeasonInfo = {
  season_number: number;
  episode_count: number;
  air_year?: number | null;
};

export type TmdbEpisodeData = {
  title: string | null;
  description: string | null;
  aired: string | null;
  thumbnail: string | null;
  thumbnailOriginal: string | null;
  season: number;
  episode: number;
};

function apiKey(): string {
  return (process.env.TMDB_API_KEY ?? "").trim();
}

function statusOf(error: any): number | null {
  const status = error?.response?.status;
  return typeof status === "number" ? status : null;
}

/**
 * Whether a failed TMDB request may succeed if tried again. A 404 is a real
 * answer (the episode or season does not exist); rate limits, gateway errors
 * and dropped connections are not.
 */
export function isTransientError(error: any): boolean {
  const status = statusOf(error);
  if (status === null) return true;
  return RETRYABLE_STATUS.has(status);
}

function retryDelay(error: any, attempt: number): number {
  const retryAfter = Number.parseFloat(
    String(error?.response?.headers?.["retry-after"] ?? ""),
  );
  if (Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(retryAfter * 1_000, RETRY_MAX_DELAY_MS);
  }
  const backoff = Math.min(RETRY_BASE_DELAY_MS * attempt, RETRY_MAX_DELAY_MS);
  return backoff + Math.floor(Math.random() * 50);
}

/**
 * TMDB drops connections when episode metadata is fetched in parallel
 * (ECONNRESET / socket hang up) and can answer 429/5xx under load. Those are
 * retried with a short backoff; a 404 for a wrong season guess is returned
 * immediately. Callers must never remember a transient failure as "no data".
 */
async function tmdbGet(
  path: string,
  params: Record<string, unknown>,
): Promise<{ data: any }> {
  const key = requestKey(path, params);
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = tmdbGetOnce(path, params);
  if (inflight.size < INFLIGHT_LIMIT) inflight.set(key, promise);
  try {
    return await promise;
  } finally {
    inflight.delete(key);
  }
}

/** Concurrent episode builds share identical TMDB reads instead of refetching. */
const INFLIGHT_LIMIT = 100;
const inflight = new Map<string, Promise<{ data: any }>>();

function requestKey(path: string, params: Record<string, unknown>): string {
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${String(params[key])}`)
    .join("&");
  return sorted ? `${path}?${sorted}` : path;
}

async function tmdbGetOnce(
  path: string,
  params: Record<string, unknown>,
): Promise<{ data: any }> {
  const operation = providerOperation("tmdb", path);
  const deadline = Date.now() + REQUEST_DEADLINE_MS;

  for (let attempt = 1; ; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(`TMDB deadline exceeded for ${path}`);
    }
    try {
      // One observation per attempt, so latency includes retries naturally in
      // the request count but each attempt's duration is still measured.
      return await trackProviderCall("tmdb", operation, () =>
        axios.get(`${BASE}${path}`, {
          params,
          timeout: Math.min(REQUEST_TIMEOUT_MS, remaining),
        }),
      );
    } catch (error: any) {
      if (!isTransientError(error) || attempt >= MAX_ATTEMPTS) throw error;
      const status = statusOf(error);
      recordProviderRetry(
        "tmdb",
        status === 429
          ? "rate_limited"
          : status && status >= 500
            ? "server_error"
            : "network",
      );
      await new Promise((resolve) =>
        setTimeout(resolve, retryDelay(error, attempt)),
      );
    }
  }
}

function imageUrl(path: string | null | undefined): string | null {
  return path ? `${IMAGE_BASE}/w780${path}` : null;
}

function originalImageUrl(path: string | null | undefined): string | null {
  return path ? `${IMAGE_BASE}/original${path}` : null;
}

const ROMAN_TO_NUM: Record<string, number> = {
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
};

const SEASON_PATTERNS: RegExp[] = [
  /\s+season\s+(\d{1,2})\s*$/i,
  /\s+(\d{1,2})(?:st|nd|rd|th)\s+season\s*$/i,
  /\s+part\s+(\d{1,2})\s*$/i,
  /\s+cour\s+(\d{1,2})\s*$/i,
];

/**
 * Best-effort season hint from a title ("... Season 2", "... II", "... 2nd
 * Season"). AniList entries are per-season, so the hint is the season TMDB
 * nests that entry under; the cumulative season map stays the fallback when a
 * title carries no marker.
 */
export function extractSeasonHint(title: string): number | null {
  for (const pattern of SEASON_PATTERNS) {
    const match = title.match(pattern);
    if (match) return Number.parseInt(match[1], 10);
  }

  const roman = title.match(/\s+(I{2,3}|IV|VI{0,3}|IX|X)\s*$/i);
  if (roman) return ROMAN_TO_NUM[roman[1].toLowerCase()] ?? null;

  return null;
}

/**
 * Drop a trailing season marker so the TMDB search runs against the base show
 * ("Attack on Titan Season 4" -> "Attack on Titan"). TMDB keeps every season
 * under one show, so the season-suffixed title finds nothing.
 */
export function stripSeasonHint(title: string): string {
  for (const pattern of SEASON_PATTERNS) {
    const stripped = title.replace(pattern, "").trim();
    if (stripped && stripped !== title.trim()) return stripped;
  }
  const roman = title.replace(/\s+(I{2,3}|IV|VI{0,3}|IX|X)\s*$/i, "").trim();
  return roman || title.trim();
}

type ShowLookup = { show: TmdbShow | null; transient: boolean };

async function searchShow(title: string): Promise<ShowLookup> {
  const key = apiKey();
  const baseTitle = stripSeasonHint(title);
  if (!key || !baseTitle) return { show: null, transient: false };

  const cacheKey = `tmdb:show:${baseTitle.toLowerCase()}`;
  const cached = await cacheGet<{ show: TmdbShow | null }>(cacheKey);
  if (cached) return { show: cached.show, transient: false };

  try {
    const response = await tmdbGet("/search/tv", {
      api_key: key,
      query: baseTitle,
      language: "en-US",
    });

    const results: any[] = response.data?.results ?? [];
    const isAnimated = (item: any) =>
      Array.isArray(item.genre_ids) &&
      item.genre_ids.includes(ANIMATION_GENRE_ID);
    const isJapanese = (item: any) =>
      item.original_language === "ja" ||
      (Array.isArray(item.origin_country) && item.origin_country.includes("JP"));

    const show =
      results.find((item) => isAnimated(item) && isJapanese(item)) ??
      results.find((item) => isAnimated(item)) ??
      null;

    const normalized: TmdbShow | null = show
      ? { id: show.id, name: show.name ?? baseTitle }
      : null;
    // A successful search that found nothing is stable enough to remember for
    // an hour. A failed search is not cached at all: remembering it for the
    // mapping TTL would blank a title's metadata for a day after one bad call.
    await cacheSet(
      cacheKey,
      { show: normalized },
      normalized ? "mapping" : "transient",
    );
    return { show: normalized, transient: false };
  } catch (error) {
    return { show: null, transient: isTransientError(error) };
  }
}

async function getShowSeasons(
  showId: number,
): Promise<TmdbSeasonInfo[] | null> {
  const key = apiKey();
  if (!key) return null;

  const cacheKey = `tmdb:seasons:${showId}`;
  const cached = await cacheGet<{ seasons: TmdbSeasonInfo[] }>(cacheKey);
  if (cached) return cached.seasons;

  try {
    const response = await tmdbGet(`/tv/${showId}`, { api_key: key });

    const seasons: TmdbSeasonInfo[] = (response.data?.seasons ?? [])
      .filter((season: any) => season.season_number > 0)
      .map((season: any) => ({
        season_number: season.season_number,
        episode_count: season.episode_count ?? 0,
        air_year: Number.parseInt(String(season.air_date ?? ""), 10) || null,
      }))
      .sort(
        (left: TmdbSeasonInfo, right: TmdbSeasonInfo) =>
          left.season_number - right.season_number,
      );

    await cacheSet(cacheKey, { seasons }, "mapping");
    return seasons;
  } catch {
    // The season list is the step every episode depends on; a failed read must
    // stay transient so the episode result is not cached as "no data".
    return null;
  }
}

/**
 * Map an absolute (MAL-style, 1..N across the whole series) episode number to
 * TMDB's per-season numbering. Two candidates per season are produced because
 * TMDB is inconsistent: most shows reset a season to 1, while a few
 * long-running shows imported in aired order keep counting straight through.
 */
export function mapAbsoluteEpisode(
  seasons: TmdbSeasonInfo[],
  absoluteEpisode: number,
): Array<{ season: number; episode: number }> {
  let cumulative = 0;
  for (const season of seasons) {
    if (season.episode_count <= 0) continue;
    const before = cumulative;
    cumulative += season.episode_count;
    if (absoluteEpisode <= cumulative) {
      const relative = absoluteEpisode - before;
      const candidates = [{ season: season.season_number, episode: relative }];
      if (relative !== absoluteEpisode) {
        candidates.push({
          season: season.season_number,
          episode: absoluteEpisode,
        });
      }
      return candidates;
    }
  }
  return [];
}

/** First air year among a season's episodes, ignoring undated ones. */
export function earliestEpisodeYear(
  episodes: Array<{ air_date?: string | null }> | null | undefined,
): number | null {
  let earliest: number | null = null;
  for (const episode of episodes ?? []) {
    const year = Number.parseInt(String(episode?.air_date ?? ""), 10);
    if (!Number.isFinite(year)) continue;
    if (earliest === null || year < earliest) earliest = year;
  }
  return earliest;
}

/**
 * Fill season air years the show listing left out. TMDB sometimes returns a
 * season with `air_date: null` in `/tv/{id}` while the season's own endpoint
 * knows the date; without it a split cour cannot be matched to its entry year.
 */
export function fillSeasonYears(
  seasons: TmdbSeasonInfo[],
  years: Record<number, number | null>,
): TmdbSeasonInfo[] {
  return seasons.map((season) => {
    if (season.air_year) return season;
    const resolved = years[season.season_number];
    return resolved ? { ...season, air_year: resolved } : season;
  });
}

/**
 * TMDB season whose air year matches an AniList entry's year. AniList entries
 * are per-season but a title often carries no season marker ("Attack on Titan
 * Final Season"), so the air year is what identifies which TMDB season the
 * entry maps to. Exact year wins; a one-year gap is tolerated because a winter
 * anime can start in December while TMDB lists the January premiere.
 */
export function pickSeasonForYear(
  seasons: TmdbSeasonInfo[],
  year: number | null,
): number | null {
  if (!year) return null;
  const dated = seasons.filter(
    (season) => season.episode_count > 0 && season.air_year,
  );
  if (dated.length < 2) return null;

  const exact = dated.find((season) => season.air_year === year);
  if (exact) return exact.season_number;

  let closest: TmdbSeasonInfo | null = null;
  for (const season of dated) {
    const gap = Math.abs((season.air_year ?? 0) - year);
    if (
      gap <= 1 &&
      (!closest || gap < Math.abs((closest.air_year ?? 0) - year))
    ) {
      closest = season;
    }
  }

  return closest?.season_number ?? null;
}

/**
 * Whether a TMDB air date can belong to an AniList entry. An episode can air
 * after the entry's year (long shows, split cours) but never years before it,
 * so an earlier date means the candidate is from a different season.
 */
export function airDateMatchesYear(
  aired: string | null | undefined,
  seasonYear: number | null,
): boolean {
  if (!aired || !seasonYear) return true;
  const year = Number.parseInt(aired.slice(0, 4), 10);
  if (!Number.isFinite(year)) return true;
  return year >= seasonYear - 1;
}

/**
 * Ordered TMDB season/episode pairs to try for one AniList episode.
 *
 * A title naming a season means that entry restarts at episode 1, so the named
 * season is tried first. Without a marker the entry's year selects the TMDB
 * season ("Attack on Titan Final Season" -> the season that premiered that
 * year). TMDB sometimes keeps every season in one flat season (Jujutsu Kaisen:
 * season 1 with 59 episodes); if the named season is absent, episode 1 of
 * another season is the wrong episode, so no candidates are returned instead of
 * a mismatched overview and still.
 */
export function buildCandidates(
  seasons: TmdbSeasonInfo[],
  absoluteEpisode: number,
  seasonHint: number | null,
  seasonYear: number | null = null,
): Array<{ season: number; episode: number }> {
  if (
    seasonHint &&
    seasonHint > 1 &&
    !seasons.some((season) => season.season_number === seasonHint)
  ) {
    return [];
  }

  const candidates: Array<{ season: number; episode: number }> = [];
  if (seasonHint && seasonHint > 0) {
    candidates.push({ season: seasonHint, episode: absoluteEpisode });
  } else {
    const byYear = pickSeasonForYear(seasons, seasonYear);
    if (byYear) candidates.push({ season: byYear, episode: absoluteEpisode });
  }
  for (const candidate of mapAbsoluteEpisode(seasons, absoluteEpisode)) {
    if (
      !candidates.some(
        (existing) =>
          existing.season === candidate.season &&
          existing.episode === candidate.episode,
      )
    ) {
      candidates.push(candidate);
    }
  }

  for (const season of [1, 2]) {
    if (
      candidates.some(
        (candidate) =>
          candidate.season === season &&
          candidate.episode === absoluteEpisode,
      )
    ) {
      continue;
    }
    candidates.push({ season, episode: absoluteEpisode });
  }

  return candidates.slice(0, 4);
}

export type TmdbSeasonEpisode = {
  episode_number: number;
  air_date: string | null;
};

/**
 * Episodes of a TMDB season from the first one that aired in the entry's year.
 * TMDB keeps multi-part seasons in one season ("Final Season" and "Final Season
 * Part 2" share season 4) and flat seasons that span years (Jujutsu Kaisen:
 * all 59 episodes in season 1), so the entry's year marks where its episodes
 * start. Episodes with no air date are dropped: they have not aired yet.
 */
export function sliceEpisodesFromYear(
  episodes: TmdbSeasonEpisode[],
  year: number | null,
): TmdbSeasonEpisode[] {
  if (!year) return episodes;
  return episodes.filter((episode) => {
    const airedYear = Number.parseInt(String(episode.air_date ?? ""), 10);
    return Number.isFinite(airedYear) && airedYear >= year;
  });
}

/** Latest TMDB season that had started by the entry's year. */
export function pickSeasonBeforeYear(
  seasons: TmdbSeasonInfo[],
  year: number | null,
): TmdbSeasonInfo | null {
  if (!year) return null;
  let picked: TmdbSeasonInfo | null = null;
  for (const season of seasons) {
    if (season.episode_count <= 0 || !season.air_year) continue;
    if (season.air_year > year) continue;
    if (!picked || season.air_year > (picked.air_year ?? 0)) picked = season;
  }
  return picked;
}

const SEASON_YEAR_LOOKUP_LIMIT = 8;

/**
 * Air year of one season, cached for a day. Read from the season endpoint's own
 * `air_date`, falling back to its earliest episode because some seasons only
 * carry a date on the episodes.
 */
async function getSeasonAirYear(
  showId: number,
  seasonNumber: number,
  key: string,
): Promise<number | null> {
  const cacheKey = `tmdb:season-year:${showId}:${seasonNumber}`;
  const cached = await cacheGet<{ air_year: number | null }>(cacheKey);
  if (cached) return cached.air_year;

  try {
    const response = await tmdbGet(`/tv/${showId}/season/${seasonNumber}`, {
      api_key: key,
    });
    const airYear =
      Number.parseInt(String(response.data?.air_date ?? ""), 10) ||
      earliestEpisodeYear(response.data?.episodes) ||
      null;
    await cacheSet(cacheKey, { air_year: airYear }, "mapping");
    return airYear;
  } catch {
    return null;
  }
}

async function withResolvedSeasonYears(
  showId: number,
  seasons: TmdbSeasonInfo[],
  key: string,
): Promise<TmdbSeasonInfo[]> {
  const undated = seasons
    .filter((season) => !season.air_year && season.episode_count > 0)
    .slice(0, SEASON_YEAR_LOOKUP_LIMIT);
  if (undated.length === 0) return seasons;

  const resolved: Record<number, number | null> = {};
  await Promise.all(
    undated.map(async (season) => {
      resolved[season.season_number] = await getSeasonAirYear(
        showId,
        season.season_number,
        key,
      );
    }),
  );
  return fillSeasonYears(seasons, resolved);
}

async function getSeasonEpisodes(
  showId: number,
  seasonNumber: number,
  key: string,
): Promise<TmdbSeasonEpisode[] | null> {
  const cacheKey = `tmdb:season:${showId}:${seasonNumber}`;
  const cached = await cacheGet<{ episodes: TmdbSeasonEpisode[] }>(cacheKey);
  if (cached) return cached.episodes;

  try {
    const response = await tmdbGet(`/tv/${showId}/season/${seasonNumber}`, {
      api_key: key,
      language: "en-US",
    });
    const episodes: TmdbSeasonEpisode[] = (response.data?.episodes ?? [])
      .map((episode: any) => ({
        episode_number: episode?.episode_number ?? 0,
        air_date: episode?.air_date || null,
      }))
      .filter((episode: TmdbSeasonEpisode) => episode.episode_number > 0);
    await cacheSet(cacheKey, { episodes }, "episodes");
    return episodes;
  } catch (error) {
    // A missing season is definitive; a transient failure is not, and must not
    // be remembered as "this season has no episodes".
    return isTransientError(error) ? null : [];
  }
}

type EpisodeLookup = { data: TmdbEpisodeData | null; transient: boolean };

async function fetchEpisodeData(
  showId: number,
  key: string,
  season: number,
  episode: number,
  seasonYear: number | null,
): Promise<EpisodeLookup> {
  try {
    const response = await tmdbGet(
      `/tv/${showId}/season/${season}/episode/${episode}`,
      { api_key: key, language: "en-US" },
    );

    const data = response.data;
    const name: string | null = data?.name?.trim?.() || null;
    const still: string | null = data?.still_path ?? null;
    const overview: string | null = data?.overview?.trim?.() || null;
    // TMDB sometimes publishes an overview before the episode's title or still,
    // so an overview alone is still usable metadata.
    if (!name && !still && !overview) return { data: null, transient: false };
    if (!airDateMatchesYear(data?.air_date ?? null, seasonYear)) {
      return { data: null, transient: false };
    }

    return {
      transient: false,
      data: {
        title: name,
        description: overview,
        aired: data?.air_date || null,
        thumbnail: imageUrl(still),
        thumbnailOriginal: originalImageUrl(still),
        season,
        episode,
      },
    };
  } catch (error) {
    // A 404 means the episode does not exist in that season; rate limits,
    // gateway errors and dropped connections are worth retrying later and must
    // not be cached as "no data".
    return { data: null, transient: isTransientError(error) };
  }
}

export type TmdbEpisodeLookupResult = {
  data: TmdbEpisodeData | null;
  /** The lookup failed in a way that a later request may resolve. */
  transient: boolean;
};

/**
 * Episode metadata plus whether a failed lookup was transient. Callers use the
 * flag to avoid caching and serving a payload that is missing metadata only
 * because TMDB was rate-limiting or dropping connections.
 */
export async function lookupTmdbEpisode(
  animeTitle: string | null | undefined,
  episode: number,
  seasonYear: number | null = null,
): Promise<TmdbEpisodeLookupResult> {
  const notFound = { data: null, transient: false };
  const key = apiKey();
  if (!key || !animeTitle?.trim()) return notFound;
  if (!Number.isInteger(episode) || episode < 1) return notFound;

  const title = animeTitle.trim();
  const seasonHint = extractSeasonHint(title);
  const lookup = await searchShow(title);
  if (!lookup.show) return { data: null, transient: lookup.transient };
  const show = lookup.show;

  // Keyed by the resolved show so two titles that TMDB maps to the same show
  // share the entry, and titles that only look alike never collide.
  const cacheKey =
    `tmdb:episode:${show.id}:${episode}:${seasonYear ?? "n"}` +
    `:${seasonHint ?? "x"}`;
  const cached = await cacheGet<{ data: TmdbEpisodeData | null }>(cacheKey);
  if (cached) return { data: cached.data, transient: false };

  const listedSeasons = await getShowSeasons(show.id);
  if (!listedSeasons) return { data: null, transient: true };
  const seasons =
    listedSeasons.length > 1
      ? await withResolvedSeasonYears(show.id, listedSeasons, key)
      : listedSeasons;
  const candidates = buildCandidates(seasons, episode, seasonHint, seasonYear);

  let transient = false;
  for (const candidate of candidates) {
    const lookup = await fetchEpisodeData(
      show.id,
      key,
      candidate.season,
      candidate.episode,
      seasonYear,
    );
    transient ||= lookup.transient;
    if (!lookup.data) continue;
    await cacheSet(cacheKey, { data: lookup.data }, "episodes");
    return { data: lookup.data, transient: false };
  }

  // Last resort for multi-part seasons: the season that was already running in
  // the entry's year, counting from the first episode that aired that year.
  // Only accepted when that slice starts mid-season; otherwise the entry could
  // be an earlier cour of the same year and the offset would be a guess.
  const host = pickSeasonBeforeYear(seasons, seasonYear);
  if (host) {
    const seasonEpisodes = await getSeasonEpisodes(
      show.id,
      host.season_number,
      key,
    );
    transient ||= seasonEpisodes === null;
    const slice = sliceEpisodesFromYear(seasonEpisodes ?? [], seasonYear);
    const target = slice[episode - 1];
    if (target && slice[0].episode_number > 1) {
      const lookup = await fetchEpisodeData(
        show.id,
        key,
        host.season_number,
        target.episode_number,
        seasonYear,
      );
      transient ||= lookup.transient;
      if (lookup.data) {
        await cacheSet(cacheKey, { data: lookup.data }, "episodes");
        return { data: lookup.data, transient: false };
      }
    }
  }

  // A transient failure says nothing about the episode, so it must not be
  // cached as "no TMDB data" — one bad request would blank the episode for an
  // hour.
  if (!transient) await cacheSet(cacheKey, { data: null }, "transient");
  return { data: null, transient };
}

/** Convenience wrapper for callers that only need the data. */
export async function getTmdbEpisodeData(
  animeTitle: string | null | undefined,
  episode: number,
  seasonYear: number | null = null,
): Promise<TmdbEpisodeData | null> {
  return (await lookupTmdbEpisode(animeTitle, episode, seasonYear)).data;
}
