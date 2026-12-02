import { describe, expect, test } from "bun:test";
import {
  normalizeTitle,
  pickBestAnikotoSlug,
  scoreTitle,
  type AnikotoSearchResult,
} from "../../src/providers/anikoto";

const result = (
  slug: string,
  title: string,
  japaneseTitle?: string,
): AnikotoSearchResult => ({ slug, title, japaneseTitle });

describe("normalizeTitle", () => {
  test("lowercases, expands ampersands and removes punctuation", () => {
    expect(normalizeTitle("Frieren: Beyond Journey's End & More")).toBe(
      "frieren beyond journeys end and more",
    );
  });
});

describe("scoreTitle", () => {
  test("scores exact matches highest", () => {
    expect(scoreTitle("Frieren", "Frieren")).toBe(100);
  });

  test("scores a base title with a season suffix", () => {
    expect(scoreTitle("Jujutsu Kaisen", "Jujutsu Kaisen (TV)")).toBe(90);
  });

  test("scores strong token overlap", () => {
    expect(
      scoreTitle("Frieren Beyond Journey", "Frieren Beyond Journey's End"),
    ).toBe(75);
  });

  test("rejects unrelated titles", () => {
    expect(scoreTitle("Jujutsu Kaisen", "Kill Blue")).toBe(0);
  });
});

describe("pickBestAnikotoSlug", () => {
  test("returns the exact title even when sequels exist", () => {
    expect(
      pickBestAnikotoSlug(
        [
          result("base", "Jujutsu Kaisen"),
          result("tv", "Jujutsu Kaisen (TV)"),
          result("s2", "Jujutsu Kaisen 2nd Season"),
        ],
        "Jujutsu Kaisen",
      ),
    ).toBe("base");
  });

  test("picks the shortest prefix match when tied", () => {
    expect(
      pickBestAnikotoSlug(
        [
          result("s2", "Jujutsu Kaisen 2nd Season"),
          result("tv", "Jujutsu Kaisen (TV)"),
          result("specials", "Jujutsu Kaisen: Specials"),
        ],
        "Jujutsu Kaisen",
      ),
    ).toBe("tv");
  });

  test("uses the Japanese title as an alternate match", () => {
    expect(
      pickBestAnikotoSlug(
        [result("jp", "Sousou no Frieren", "Frieren: Beyond Journey's End")],
        "Frieren: Beyond Journey's End",
      ),
    ).toBe("jp");
  });

  test("refuses to guess between unrelated equal scores", () => {
    expect(
      pickBestAnikotoSlug(
        [
          result("a", "Beyond Frieren Journey"),
          result("b", "Journey Beyond Frieren"),
        ],
        "Frieren Beyond Journey",
      ),
    ).toBeNull();
  });

  test("returns null when nothing scores high enough", () => {
    expect(pickBestAnikotoSlug([result("x", "One Piece")], "Bleach")).toBeNull();
  });
});
