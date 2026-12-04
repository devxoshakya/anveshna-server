import { describe, expect, test } from "bun:test";
import { parseMalAirDate } from "../../src/providers/mal";

describe("parseMalAirDate", () => {
  test("converts MAL's month-name dates to ISO", () => {
    expect(parseMalAirDate("Nov 26, 2026")).toBe("2026-11-26");
    expect(parseMalAirDate("Oct 2, 2026")).toBe("2026-10-02");
    expect(parseMalAirDate("  Jan 5, 2024 ")).toBe("2024-01-05");
  });

  test("keeps an already-ISO date", () => {
    expect(parseMalAirDate("2023-09-29")).toBe("2023-09-29");
  });

  test("returns null for unknown, empty or malformed dates", () => {
    expect(parseMalAirDate("Not yet aired")).toBeNull();
    expect(parseMalAirDate("")).toBeNull();
    expect(parseMalAirDate(null)).toBeNull();
    expect(parseMalAirDate("Foo 1, 2020")).toBeNull();
    expect(parseMalAirDate("Nov 40, 2026")).toBeNull();
  });
});
