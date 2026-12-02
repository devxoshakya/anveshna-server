export const SEASONS = ["WINTER", "SPRING", "SUMMER", "FALL"] as const;

export type Season = (typeof SEASONS)[number];

export type SeasonRef = {
  season: Season;
  year: number;
};

/**
 * AniList seasons change every three months. UTC is used so the answer does
 * not depend on the region a Worker happens to run in.
 */
export function currentSeason(date: Date = new Date()): SeasonRef {
  const season = SEASONS[Math.floor(date.getUTCMonth() / 3)];
  return { season, year: date.getUTCFullYear() };
}

export function nextSeason({ season, year }: SeasonRef): SeasonRef {
  const index = SEASONS.indexOf(season);
  return index === SEASONS.length - 1
    ? { season: "WINTER", year: year + 1 }
    : { season: SEASONS[index + 1], year };
}
