import { describe, expect, test } from "bun:test";
import { currentSeason, nextSeason } from "../../src/utils/season";

describe("currentSeason", () => {
  test("maps each quarter to an AniList season", () => {
    expect(currentSeason(new Date(Date.UTC(2026, 0, 15)))).toEqual({
      season: "WINTER",
      year: 2026,
    });
    expect(currentSeason(new Date(Date.UTC(2026, 3, 1)))).toEqual({
      season: "SPRING",
      year: 2026,
    });
    expect(currentSeason(new Date(Date.UTC(2026, 6, 1)))).toEqual({
      season: "SUMMER",
      year: 2026,
    });
    expect(currentSeason(new Date(Date.UTC(2026, 9, 1)))).toEqual({
      season: "FALL",
      year: 2026,
    });
  });
});

describe("nextSeason", () => {
  test("advances within a year", () => {
    expect(nextSeason({ season: "WINTER", year: 2026 })).toEqual({
      season: "SPRING",
      year: 2026,
    });
  });

  test("rolls FALL into WINTER of the next year", () => {
    expect(nextSeason({ season: "FALL", year: 2026 })).toEqual({
      season: "WINTER",
      year: 2027,
    });
  });
});
