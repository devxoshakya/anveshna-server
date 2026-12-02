import { describe, expect, test } from "bun:test";
import {
  getEpisodeStreams,
  type StreamDeps,
} from "../../src/services/streams";
import {
  anikotoEpisodes,
  anikotoServers,
  anikotoStream,
  basicMedia,
  desidubEpisodes,
  desidubServers,
  desidubStream,
  megaplayStream,
  siteIds,
} from "../fixtures";

const baseUrl = "https://api.example";

function deps(overrides: Partial<StreamDeps> = {}): StreamDeps {
  return {
    fetchMediaBasic: async () => basicMedia,
    getSiteIds: async () => siteIds,
    getAnikotoEpisodes: async () => anikotoEpisodes,
    getAnikotoServers: async () => anikotoServers,
    getAnikotoEmbedUrl: async () => anikotoStream,
    getDesidubEpisodes: async () => desidubEpisodes,
    getDesidubServers: async () => desidubServers,
    getDesidubStream: async () => desidubStream,
    getMegaPlayStream: async () => megaplayStream,
    ...overrides,
  };
}

describe("getEpisodeStreams", () => {
  test("resolves every matching Anikoto server and proxies its assets", async () => {
    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "sub", provider: "anikoto", baseUrl },
      deps(),
    );

    expect(result.providers).toEqual([
      { provider: "anikoto", available: true, error: null },
    ]);
    expect(result.sources).toHaveLength(2);
    expect(result.sources.map((source) => source.server)).toEqual([
      "HD-1",
      "HD-2",
    ]);
    expect(result.sources[0].playbackMode).toBe("hls");
    expect(result.sources[0].m3u8).toBe(
      "https://cdn.example/master.m3u8",
    );
    expect(result.sources[0].hlsProxyUrl).toContain(
      "https://api.example/api/proxy/hls?url=",
    );
    expect(result.sources[0].subtitles[0].proxyUrl).toContain(
      "https://api.example/api/proxy/subtitle?url=",
    );
    expect(result.sources[0].availableServers).toEqual(["HD-1", "HD-2"]);
  });

  test("combines all providers and audio types for type=all", async () => {
    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "all", provider: "all", baseUrl },
      deps(),
    );

    expect(result.sources).toHaveLength(8);
    expect(result.providers.map((provider) => provider.provider)).toEqual([
      "anikoto",
      "megaplay",
      "desidub",
    ]);
    expect(result.sources.some((source) => source.type === "raw")).toBe(true);
    expect(
      result.sources.find((source) => source.provider === "desidub")?.dubGroup,
    ).toBe("Hindi");
  });

  test("keeps per-server failures out of the top-level response", async () => {
    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "sub", provider: "anikoto", baseUrl },
      deps({
        getAnikotoEmbedUrl: async (sourceId) => {
          if (sourceId === "a1") throw new Error("decrypt failed");
          if (sourceId === "a2") return null;
          return anikotoStream;
        },
      }),
    );

    expect(result.sources).toHaveLength(0);
    expect(result.failures).toEqual([
      { provider: "anikoto", server: "HD-1", error: "decrypt failed" },
      {
        provider: "anikoto",
        server: "HD-2",
        error: "Stream resolver returned no source.",
      },
    ]);
    expect(result.providers[0]).toEqual({
      provider: "anikoto",
      available: false,
      error: "All Anikoto servers failed to resolve.",
    });
  });

  test("reports unavailable providers without failing the request", async () => {
    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "sub", provider: "all", baseUrl },
      deps({
        getSiteIds: async () => ({
          ...siteIds,
          siteIds: {},
        }),
      }),
    );

    expect(result.providers.find((p) => p.provider === "anikoto")).toMatchObject({
      available: false,
      error: "Not indexed on Anikoto.",
    });
    expect(result.providers.find((p) => p.provider === "desidub")).toMatchObject({
      available: false,
      error: "Not indexed on DesiDub.",
    });
    expect(result.providers.find((p) => p.provider === "megaplay")).toMatchObject({
      available: true,
    });
  });

  test("returns MP4 sources and their proxy URL", async () => {
    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "dub", provider: "desidub", baseUrl },
      deps({
        getDesidubStream: async () => ({ ...desidubStream, m3u8: null }),
      }),
    );

    expect(result.sources).toHaveLength(2);
    expect(result.sources[0].playbackMode).toBe("mp4");
    expect(result.sources[0].mp4).toBe("https://cdn.example/hindi.mp4");
    expect(result.sources[0].mp4ProxyUrl).toBe(
      "https://api.example/api/proxy/video?url=https%3A%2F%2Fcdn.example%2Fhindi.mp4&ref=https%3A%2F%2Fdesidub.example%2F",
    );
    expect(result.sources[0].audioTracks[0].proxyUrl).toContain(
      "https://api.example/api/proxy/hls?url=",
    );
    expect(result.sources[0].qualities[0].proxyUrl).toContain(
      "https://api.example/api/proxy/hls?url=",
    );
  });

  test("rejects decimal episode numbers for MegaPlay", async () => {
    const result = await getEpisodeStreams(
      154587,
      1.5,
      { type: "sub", provider: "megaplay", baseUrl },
      deps(),
    );

    expect(result.sources).toHaveLength(0);
    expect(result.providers[0].error).toBe(
      "MegaPlay only supports whole episode numbers.",
    );
  });

  test("honors a single-provider filter", async () => {
    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "sub", provider: "megaplay", baseUrl },
      deps(),
    );

    expect(result.provider).toBe("megaplay");
    expect(result.providers).toHaveLength(1);
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].provider).toBe("megaplay");
  });

  test("resolves MegaPlay without the title-based provider mapping", async () => {
    let siteIdsCalled = false;

    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "sub", provider: "megaplay", baseUrl },
      deps({
        getSiteIds: async () => {
          siteIdsCalled = true;
          return siteIds;
        },
      }),
    );

    expect(siteIdsCalled).toBe(false);
    expect(result.provider).toBe("megaplay");
    expect(result.providers[0].available).toBe(true);
  });

  test("maps only the requested title-based provider", async () => {
    let mappingSource: string | undefined;

    const result = await getEpisodeStreams(
      154587,
      1,
      { type: "sub", provider: "anikoto", baseUrl },
      deps({
        getSiteIds: async (_id, source) => {
          mappingSource = source;
          return siteIds;
        },
      }),
    );

    expect(mappingSource).toBe("anikoto");
    expect(result.provider).toBe("anikoto");
    expect(result.sources).toHaveLength(2);
  });
});
