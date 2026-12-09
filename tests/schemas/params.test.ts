import { describe, expect, test } from "bun:test";
import {
  animeIdParamSchema,
  episodeParamSchema,
  episodeQuerySchema,
  listingQuerySchema,
  proxyQuerySchema,
  searchQuerySchema,
  streamQuerySchema,
  trendingQuerySchema,
} from "../../src/schemas/params";

describe("query schemas", () => {
  test("applies the UI defaults", () => {
    expect(listingQuerySchema.parse({})).toEqual({ page: 1, perPage: 24 });
    expect(trendingQuerySchema.parse({})).toEqual({ page: 1 });
    expect(trendingQuerySchema.parse({ view: "compact" })).toEqual({
      page: 1,
      view: "compact",
    });
    expect(searchQuerySchema.parse({})).toMatchObject({
      page: 1,
      perPage: 17,
      sort: "POPULARITY_DESC",
    });
    expect(streamQuerySchema.parse({})).toEqual({
      type: "sub",
      provider: "anikoto",
    });
    expect(episodeQuerySchema.parse({})).toEqual({
      provider: "megaplay",
      probe: true,
    });
    expect(episodeQuerySchema.parse({ provider: "all", probe: "true" })).toEqual(
      {
        provider: "all",
        probe: true,
      },
    );
  });

  test("coerces numeric query and path parameters", () => {
    expect(trendingQuerySchema.parse({ page: "2", perPage: "10" })).toMatchObject({
      page: 2,
      perPage: 10,
    });
    expect(animeIdParamSchema.parse({ id: "154587" })).toEqual({ id: 154587 });
    expect(episodeParamSchema.parse({ id: "154587", ep: "1.5" })).toEqual({
      id: 154587,
      ep: 1.5,
    });
  });

  test("rejects out-of-range pagination and invalid enums", () => {
    expect(trendingQuerySchema.safeParse({ perPage: "51" }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ sort: "RANDOM" }).success).toBe(false);
    expect(streamQuerySchema.safeParse({ type: "commentary" }).success).toBe(
      false,
    );
    expect(
      episodeQuerySchema.safeParse({ provider: "animeheaven" }).success,
    ).toBe(false);
    expect(episodeQuerySchema.safeParse({ probe: "maybe" }).success).toBe(false);
    expect(episodeParamSchema.safeParse({ id: "0", ep: "1" }).success).toBe(
      false,
    );
    expect(episodeParamSchema.safeParse({ id: "1", ep: "0" }).success).toBe(
      false,
    );
  });

  test("requires absolute proxy URLs", () => {
    expect(proxyQuerySchema.safeParse({ url: "not-a-url" }).success).toBe(false);
    expect(
      proxyQuerySchema.safeParse({ url: "https://cdn.example/a.m3u8" }).success,
    ).toBe(true);
  });
});
