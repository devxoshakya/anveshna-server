import { describe, expect, test } from "bun:test";
import { CACHE_TTL } from "../../src/lib/cache";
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
