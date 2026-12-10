import { describe, expect, test } from "bun:test";
import { airingTtl, CACHE_TTL } from "../../src/lib/cache";
import { recordCacheRefresh, registry } from "../../src/lib/metrics";

describe("optimized cache TTLs", () => {
  test("match the dataset contract", () => {
    expect({
      topAiring: CACHE_TTL.topAiring,
      upcoming: CACHE_TTL.upcoming,
      trendingCompact: CACHE_TTL.trendingCompact,
      trendingExpanded: CACHE_TTL.trendingExpanded,
      popular: CACHE_TTL.popular,
      topRated: CACHE_TTL.topRated,
    }).toEqual({
      topAiring: 21_600,
      upcoming: 259_200,
      trendingCompact: 43_200,
      trendingExpanded: 43_200,
      popular: 604_800,
      topRated: 604_800,
    });
  });

  test("keeps a completed episode list for 30 days", () => {
    expect(CACHE_TTL.episodesCompleted).toBe(2_592_000);
  });
});

describe("airingTtl", () => {
  test("expires just before the next episode airs", () => {
    expect(airingTtl({ timeUntilAiring: 86_400 }, 3_600)).toBe(86_100);
  });

  test("falls back when AniList reports no next airing episode", () => {
    expect(airingTtl(null, 3_600)).toBe(3_600);
    expect(airingTtl(undefined, 3_600)).toBe(3_600);
    expect(airingTtl({ timeUntilAiring: 0 }, 3_600)).toBe(3_600);
    expect(airingTtl({ timeUntilAiring: Number.NaN }, 3_600)).toBe(3_600);
  });

  test("clamps a wait that is too short or too long", () => {
    expect(airingTtl({ timeUntilAiring: 100 }, 3_600)).toBe(60);
    expect(airingTtl({ timeUntilAiring: 10_000_000 }, 3_600)).toBe(604_800);
  });
});

describe("cache refresh metric", () => {
  test("counts refreshes per dataset label", async () => {
    recordCacheRefresh("home_upcoming");

    const metric = (await registry.getMetricsAsJSON()).find(
      (entry) => entry.name === "anveshna_cache_refresh_total",
    ) as
      | { values?: Array<{ labels: Record<string, string>; value: number }> }
      | undefined;

    const row = metric?.values?.find(
      (value) =>
        value.labels.dataset === "home_upcoming" &&
        value.labels.service === "anveshna-api",
    );

    expect(row?.value).toBeGreaterThanOrEqual(1);
  });
});
