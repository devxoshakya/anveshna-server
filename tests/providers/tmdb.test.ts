import { describe, expect, test } from "bun:test";
import {
  airDateMatchesYear,
  buildCandidates,
  earliestEpisodeYear,
  fillSeasonYears,
  extractSeasonHint,
  isTransientError,
  mapAbsoluteEpisode,
  pickSeasonBeforeYear,
  pickSeasonForYear,
  sliceEpisodesFromYear,
  stripSeasonHint,
} from "../../src/providers/tmdb";

describe("isTransientError", () => {
  test("treats rate limits and gateway errors as transient", () => {
    for (const status of [429, 500, 502, 503, 504]) {
      expect(isTransientError({ response: { status } })).toBe(true);
    }
  });

  test("treats definitive client errors as non-transient", () => {
    expect(isTransientError({ response: { status: 404 } })).toBe(false);
    expect(isTransientError({ response: { status: 400 } })).toBe(false);
  });

  test("treats missing responses as network failures", () => {
    expect(isTransientError({ code: "ECONNRESET" })).toBe(true);
    expect(isTransientError(new Error("socket hang up"))).toBe(true);
  });
});

describe("mapAbsoluteEpisode", () => {
  const seasons = [
    { season_number: 1, episode_count: 32 },
    { season_number: 2, episode_count: 21 },
    { season_number: 3, episode_count: 18 },
  ];

  test("maps an absolute episode into the right season", () => {
    expect(mapAbsoluteEpisode(seasons, 54)).toEqual([
      { season: 3, episode: 1 },
      { season: 3, episode: 54 },
    ]);
  });

  test("keeps the relative candidate first for normal numbering", () => {
    expect(mapAbsoluteEpisode(seasons, 24)).toEqual([
      { season: 1, episode: 24 },
    ]);
  });

  test("returns nothing when the episode is beyond every season", () => {
    expect(mapAbsoluteEpisode(seasons, 999)).toEqual([]);
  });
});

describe("extractSeasonHint", () => {
  test("reads season words, ordinals and roman numerals", () => {
    expect(extractSeasonHint("Attack on Titan Season 3")).toBe(3);
    expect(extractSeasonHint("Show 2nd Season")).toBe(2);
    expect(extractSeasonHint("Youjo Senki II")).toBe(2);
  });

  test("returns null for a base title", () => {
    expect(extractSeasonHint("Frieren: Beyond Journey's End")).toBeNull();
  });
});

describe("airDateMatchesYear", () => {
  test("rejects an episode that aired years before the entry", () => {
    expect(airDateMatchesYear("2013-04-07", 2022)).toBe(false);
  });

  test("accepts the entry year, later years and unknown dates", () => {
    expect(airDateMatchesYear("2020-12-07", 2020)).toBe(true);
    expect(airDateMatchesYear("2022-03-07", 2020)).toBe(true);
    expect(airDateMatchesYear(null, 2020)).toBe(true);
    expect(airDateMatchesYear("2013-04-07", null)).toBe(true);
  });
});

describe("earliestEpisodeYear", () => {
  test("uses the earliest dated episode", () => {
    expect(
      earliestEpisodeYear([
        { air_date: null },
        { air_date: "2024-04-07" },
        { air_date: "2023-12-31" },
      ]),
    ).toBe(2023);
  });

  test("returns null when nothing is dated", () => {
    expect(earliestEpisodeYear([{ air_date: null }, {}])).toBeNull();
    expect(earliestEpisodeYear(null)).toBeNull();
  });
});

describe("fillSeasonYears", () => {
  const seasons = [
    { season_number: 1, episode_count: 12, air_year: 2023 },
    { season_number: 2, episode_count: 12, air_year: null },
    { season_number: 3, episode_count: 12, air_year: null },
  ];

  test("fills only seasons whose year was missing", () => {
    const filled = fillSeasonYears(seasons, { 1: 1999, 2: 2024, 3: null });
    expect(filled[0].air_year).toBe(2023);
    expect(filled[1].air_year).toBe(2024);
    expect(filled[2].air_year).toBeNull();
  });

  test("keeps the season list intact when nothing resolves", () => {
    expect(fillSeasonYears(seasons, {})).toEqual(seasons);
  });
});

describe("pickSeasonForYear with a resolved split cour", () => {
  test("matches a season whose year came from its own endpoint", () => {
    const seasons = fillSeasonYears(
      [
        { season_number: 1, episode_count: 12, air_year: 2023 },
        { season_number: 2, episode_count: 12, air_year: null },
      ],
      { 2: 2024 },
    );
    expect(buildCandidates(seasons, 1, null, 2024)[0]).toEqual({
      season: 2,
      episode: 1,
    });
  });
});

describe("sliceEpisodesFromYear", () => {
  // Attack on Titan season 4: part 1 in 2020-2021, part 2 in 2022.
  const season = [
    { episode_number: 1, air_date: "2020-12-07" },
    { episode_number: 16, air_date: "2021-03-29" },
    { episode_number: 17, air_date: "2022-01-10" },
    { episode_number: 28, air_date: "2022-04-04" },
    { episode_number: 29, air_date: null },
  ];

  test("starts a part-2 entry at its first episode of that year", () => {
    const slice = sliceEpisodesFromYear(season, 2022);
    expect(slice[0].episode_number).toBe(17);
    expect(slice).toHaveLength(2);
  });

  test("keeps the whole season when the year covers it", () => {
    expect(sliceEpisodesFromYear(season, 2020)).toHaveLength(4);
  });

  test("returns everything when no year is known", () => {
    expect(sliceEpisodesFromYear(season, null)).toHaveLength(5);
  });
});

describe("pickSeasonBeforeYear", () => {
  const seasons = [
    { season_number: 1, episode_count: 25, air_year: 2013 },
    { season_number: 3, episode_count: 22, air_year: 2018 },
    { season_number: 4, episode_count: 28, air_year: 2020 },
  ];

  test("picks the season already running in the entry's year", () => {
    expect(pickSeasonBeforeYear(seasons, 2022)?.season_number).toBe(4);
  });

  test("returns nothing before the first season or without a year", () => {
    expect(pickSeasonBeforeYear(seasons, 2010)).toBeNull();
    expect(pickSeasonBeforeYear(seasons, null)).toBeNull();
  });
});

describe("pickSeasonForYear", () => {
  const seasons = [
    { season_number: 1, episode_count: 25, air_year: 2013 },
    { season_number: 2, episode_count: 12, air_year: 2017 },
    { season_number: 3, episode_count: 22, air_year: 2018 },
    { season_number: 4, episode_count: 16, air_year: 2020 },
  ];

  test("picks the season that premiered in the entry's year", () => {
    expect(pickSeasonForYear(seasons, 2020)).toBe(4);
  });

  test("tolerates a one-year winter/January gap", () => {
    expect(pickSeasonForYear(seasons, 2021)).toBe(4);
    expect(pickSeasonForYear(seasons, 2012)).toBe(1);
  });

  test("gives up when no season is close", () => {
    expect(pickSeasonForYear(seasons, 1999)).toBeNull();
    expect(pickSeasonForYear(seasons, null)).toBeNull();
  });

  test("needs dated seasons to disambiguate", () => {
    expect(pickSeasonForYear([{ season_number: 1, episode_count: 59 }], 2020)).toBeNull();
  });
});

describe("buildCandidates", () => {
  const seasons = [
    { season_number: 1, episode_count: 24 },
    { season_number: 2, episode_count: 12 },
  ];

  test("uses the entry's year when the title names no season", () => {
    const dated = [
      { season_number: 1, episode_count: 25, air_year: 2013 },
      { season_number: 4, episode_count: 16, air_year: 2020 },
    ];
    expect(buildCandidates(dated, 1, null, 2020)[0]).toEqual({
      season: 4,
      episode: 1,
    });
  });

  test("tries the season named in the title first", () => {
    expect(buildCandidates(seasons, 1, 2)[0]).toEqual({ season: 2, episode: 1 });
  });

  test("uses cumulative numbering when the title names no season", () => {
    expect(buildCandidates(seasons, 26, null)[0]).toEqual({
      season: 2,
      episode: 2,
    });
  });

  test("returns nothing when TMDB has no such season", () => {
    const flat = [{ season_number: 1, episode_count: 59 }];
    expect(buildCandidates(flat, 1, 2)).toEqual([]);
  });

  test("keeps candidates unique and bounded", () => {
    const candidates = buildCandidates(seasons, 5, null);
    const keys = candidates.map((c) => `${c.season}-${c.episode}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(candidates.length).toBeLessThanOrEqual(4);
  });
});

describe("stripSeasonHint", () => {
  test("removes the trailing season marker for the TMDB search", () => {
    expect(stripSeasonHint("Attack on Titan Season 4")).toBe("Attack on Titan");
    expect(stripSeasonHint("JUJUTSU KAISEN 2nd Season")).toBe("JUJUTSU KAISEN");
    expect(stripSeasonHint("Youjo Senki II")).toBe("Youjo Senki");
  });

  test("leaves a base title untouched", () => {
    expect(stripSeasonHint("Solo Leveling")).toBe("Solo Leveling");
  });
});
