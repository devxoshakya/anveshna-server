import { anilistClient } from "./http";
import { cacheGet, cacheSet } from "./cache";
import { findAnikotoSlug } from "./anikoto";
import { findDesidubSlug } from "./desidub";
import { getMalMetadata } from "./mal";

export type ProviderName = "anikoto" | "megaplay" | "desidub";

export type SiteIds = {
  anilistId: number | null;
  malId: number | null;
  title: string;
  altTitle: string | null;
  siteIds: {
    anikoto?: string;
    desidub?: string;
  };
};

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

async function enrich(
  result: SiteIds,
  source?: ProviderName,
): Promise<SiteIds> {
  if (result.title === "Unknown") return result;

  const needAnikoto = !source || source === "anikoto";
  const needDesidub = !source || source === "desidub";

  if (needAnikoto && !result.siteIds.anikoto) {
    result.siteIds.anikoto =
      (await findAnikotoSlug(result.title).catch(() => null)) ??
      (result.altTitle
        ? await findAnikotoSlug(result.altTitle).catch(() => null)
        : null) ??
      undefined;
  }

  if (needDesidub && !result.siteIds.desidub) {
    result.siteIds.desidub =
      (await findDesidubSlug(result.title).catch(() => null)) ??
      (result.altTitle
        ? await findDesidubSlug(result.altTitle).catch(() => null)
        : null) ??
      undefined;
  }

  return result;
}

/**
 * Resolve an AniList ID to the IDs/titles used by the streaming providers.
 * Anikoto and DesiDub are title-based, so this is the one mapping step that
 * cannot be avoided. MegaPlay is ID-native and needs no slug.
 */
export async function getSiteIds(
  anilistId: number,
  source?: ProviderName,
): Promise<SiteIds | null> {
  if (!Number.isInteger(anilistId) || anilistId <= 0) return null;

  const cacheKey = `siteids:${anilistId}`;
  const cached = cacheGet<SiteIds>(cacheKey);
  if (cached) {
    return enrich(cached, source);
  }

  const info = await fetchAniListTitle(anilistId).catch(() => ({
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
  if (result.title !== "Unknown") cacheSet(cacheKey, result, "mapping");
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
  const cached = cacheGet<SiteIds>(cacheKey);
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
  cacheSet(cacheKey, result, "mapping");
  return result;
}
