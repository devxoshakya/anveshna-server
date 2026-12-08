import { anilistClient } from "./http";
import { cacheGet, cacheSet } from "./cache";
import { findAnikotoSlug } from "./anikoto";
import { getMalMetadata } from "./mal";

export type ProviderName = "anikoto" | "megaplay";

export type SiteIds = {
  anilistId: number | null;
  malId: number | null;
  title: string;
  altTitle: string | null;
  siteIds: {
    anikoto?: string;
  };
};

/**
 * Callers that already fetched the AniList media payload can hand its title and
 * MAL id over, so the mapper does not have to ask AniList for the same fields a
 * second time.
 */
export type SiteIdHint = {
  title?: string | null;
  altTitle?: string | null;
  malId?: number | null;
};

/** Build a mapping hint from an AniList media payload. */
export function siteIdHint(media: {
  idMal?: number | null;
  title?: {
    romaji?: string | null;
    english?: string | null;
    native?: string | null;
    userPreferred?: string | null;
  } | null;
}): SiteIdHint {
  const english = media.title?.english || null;
  const romaji = media.title?.romaji || null;
  const title =
    english ??
    romaji ??
    media.title?.userPreferred ??
    media.title?.native ??
    null;
  const altTitle =
    title && romaji && romaji !== title
      ? romaji
      : title && english && english !== title
        ? english
        : null;

  return { title, altTitle, malId: media.idMal ?? null };
}

type AniListTitle = {
  title: string;
  altTitle: string | null;
  malId: number | null;
};

async function fetchAniListTitle(anilistId: number): Promise<AniListTitle> {
  const query = `query ($id: Int) {
    Media(id: $id, type: ANIME) {
      idMal
      title { romaji english }
    }
  }`;

  const response = await anilistClient.post("", {
    query,
    variables: { id: anilistId },
  });
  const media = response.data?.data?.Media;
  const english: string | null = media?.title?.english ?? null;
  const romaji: string | null = media?.title?.romaji ?? null;

  return {
    title: english ?? romaji ?? "Unknown",
    altTitle: english && romaji && english !== romaji ? romaji : null,
    malId: media?.idMal ?? null,
  };
}

/**
 * Enrich a cached/skeleton mapping with the title-based provider slug. Anikoto
 * is the only title-based provider; MegaPlay is ID-native and needs no slug.
 */
async function enrich(
  result: SiteIds,
  source?: ProviderName,
): Promise<SiteIds> {
  if (result.title === "Unknown") return result;
  if (source === "megaplay" || result.siteIds.anikoto) return result;

  // The alternate title is only worth a request when the primary one missed.
  const slug =
    (await findAnikotoSlug(result.title).catch(() => null)) ??
    (result.altTitle
      ? await findAnikotoSlug(result.altTitle).catch(() => null)
      : null);
  if (slug) result.siteIds.anikoto = slug;

  return result;
}

/**
 * Resolve an AniList ID to the IDs/titles used by the streaming providers.
 * Anikoto is title-based, so this is the one mapping step that cannot be
 * avoided. MegaPlay is ID-native and needs no slug.
 */
export async function getSiteIds(
  anilistId: number,
  source?: ProviderName,
  hint?: SiteIdHint,
): Promise<SiteIds | null> {
  if (!Number.isInteger(anilistId) || anilistId <= 0) return null;

  const cacheKey = `siteids:${anilistId}`;
  const cached = await cacheGet<SiteIds>(cacheKey);
  if (cached) {
    return enrich(cached, source);
  }

  const info = hint?.title
    ? {
        title: hint.title,
        altTitle: hint.altTitle ?? null,
        malId: hint.malId ?? null,
      }
    : await fetchAniListTitle(anilistId).catch(() => ({
        title: "Unknown",
        altTitle: null,
        malId: null,
      }));

  const result: SiteIds = {
    anilistId,
    malId: info.malId,
    title: info.title,
    altTitle: info.altTitle,
    siteIds: {},
  };

  await enrich(result, source);
  if (result.title !== "Unknown") await cacheSet(cacheKey, result, "mapping");
  return result;
}

/**
 * MAL-only fallback. Useful if AniList is unavailable, and also gives the
 * provider mappers a second title candidate for difficult matches.
 */
export async function getSiteIdsByMal(
  malId: number,
  source?: ProviderName,
): Promise<SiteIds | null> {
  if (!Number.isInteger(malId) || malId <= 0) return null;

  const cacheKey = `siteids:mal:${malId}`;
  const cached = await cacheGet<SiteIds>(cacheKey);
  if (cached) return enrich(cached, source);

  const details = await getMalMetadata(malId).catch(() => null);
  if (!details) return null;

  const romaji = details.title || null;
  const english = details.titleEnglish || null;

  const result: SiteIds = {
    anilistId: null,
    malId,
    title: romaji || english || "Unknown",
    altTitle:
      english && romaji && english !== romaji ? english : null,
    siteIds: {},
  };

  await enrich(result, source);
  await cacheSet(cacheKey, result, "mapping");
  return result;
}
