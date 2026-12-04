import { describe, expect, test } from "bun:test";
import {
  assertSafeProxyUrl,
  fetchVideo,
  proxyHlsUrl,
  proxySegmentUrl,
  proxySubtitleUrl,
  proxyVideoUrl,
  rewriteHlsPlaylist,
  srtToVtt,
} from "../../src/services/proxy";

describe("proxy URL builders", () => {
  test("encode the upstream URL and referer", () => {
    expect(
      proxyHlsUrl(
        "https://api.example",
        "https://cdn.example/a.m3u8",
        "https://ref.example/",
      ),
    ).toBe(
      "https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fa.m3u8&ref=https%3A%2F%2Fref.example%2F",
    );

    expect(proxySubtitleUrl("https://api.example", "https://cdn.example/a.vtt")).toBe(
      "https://api.example/api/proxy/subtitle?url=https%3A%2F%2Fcdn.example%2Fa.vtt",
    );

    expect(proxyVideoUrl("https://api.example", "https://cdn.example/a.mp4")).toBe(
      "https://api.example/api/proxy/video?url=https%3A%2F%2Fcdn.example%2Fa.mp4",
    );

    expect(
      proxyVideoUrl(
        "https://api.example",
        "https://cdn.example/a.mp4",
        "https://ref.example/",
      ),
    ).toBe(
      "https://api.example/api/proxy/video?url=https%3A%2F%2Fcdn.example%2Fa.mp4&ref=https%3A%2F%2Fref.example%2F",
    );

    expect(
      proxySegmentUrl(
        "https://api.example",
        "https://cdn.example/1.ts",
        "https://ref.example/",
      ),
    ).toBe(
      "https://api.example/api/proxy/segment?url=https%3A%2F%2Fcdn.example%2F1.ts&ref=https%3A%2F%2Fref.example%2F",
    );
  });
});

describe("assertSafeProxyUrl", () => {
  test("accepts public http and https URLs", () => {
    expect(assertSafeProxyUrl("https://cdn.example/a.m3u8").hostname).toBe(
      "cdn.example",
    );
    expect(assertSafeProxyUrl("http://cdn.example/a.mp4").protocol).toBe(
      "http:",
    );
  });

  test("rejects non-http schemes and private hosts", () => {
    expect(() => assertSafeProxyUrl("file:///etc/passwd")).toThrow(
      "Only http and https",
    );
    expect(() => assertSafeProxyUrl("http://127.0.0.1/secret")).toThrow(
      "Private network",
    );
    expect(() => assertSafeProxyUrl("http://localhost/secret")).toThrow(
      "Private network",
    );
    expect(() => assertSafeProxyUrl("http://192.168.1.10/secret")).toThrow(
      "Private network",
    );
    expect(() => assertSafeProxyUrl("http://[::1]/secret")).toThrow(
      "Private network",
    );
  });
});

describe("rewriteHlsPlaylist", () => {
  test("routes variants, subtitles, keys and init maps to the right proxy", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",DEFAULT=NO,URI="audio/en.m3u8"',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",URI="subs/en.vtt"',
      "#EXT-X-STREAM-INF:BANDWIDTH=1000000,AUDIO=\"audio\"",
      "video/720p.m3u8",
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXT-X-MAP:URI="init.mp4"',
    ].join("\n");

    const rewritten = rewriteHlsPlaylist(
      playlist,
      "https://cdn.example/path/master.m3u8",
      "https://api.example",
      "https://ref.example/",
    );

    expect(rewritten).toContain(
      "https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fpath%2Fvideo%2F720p.m3u8&ref=https%3A%2F%2Fref.example%2F",
    );
    expect(rewritten).toContain(
      "URI=\"https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fpath%2Faudio%2Fen.m3u8&ref=https%3A%2F%2Fref.example%2F\"",
    );
    expect(rewritten).toContain(
      "URI=\"https://api.example/api/proxy/subtitle?url=https%3A%2F%2Fcdn.example%2Fpath%2Fsubs%2Fen.vtt&ref=https%3A%2F%2Fref.example%2F\"",
    );
    expect(rewritten).toContain(
      "URI=\"https://api.example/api/proxy/segment?url=https%3A%2F%2Fcdn.example%2Fpath%2Fkey.bin&ref=https%3A%2F%2Fref.example%2F\"",
    );
    expect(rewritten).toContain(
      "URI=\"https://api.example/api/proxy/segment?url=https%3A%2F%2Fcdn.example%2Fpath%2Finit.mp4&ref=https%3A%2F%2Fref.example%2F\"",
    );
  });

  test("routes media-playlist segments through the binary proxy", () => {
    const playlist = [
      "#EXTM3U",
      "#EXT-X-VERSION:3",
      "#EXTINF:10,",
      "segments/1.ts",
      "#EXT-X-ENDLIST",
    ].join("\n");

    const rewritten = rewriteHlsPlaylist(
      playlist,
      "https://cdn.example/path/720p.m3u8",
      "https://api.example",
      "https://ref.example/",
    );

    expect(rewritten).toContain(
      "https://api.example/api/proxy/segment?url=https%3A%2F%2Fcdn.example%2Fpath%2Fsegments%2F1.ts&ref=https%3A%2F%2Fref.example%2F",
    );
    expect(rewritten).not.toContain("/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fpath%2Fsegments");
  });

  test("marks the first audio rendition as default when none is", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",DEFAULT=NO,AUTOSELECT=NO,URI="en.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Hindi",DEFAULT=NO,AUTOSELECT=NO,URI="hi.m3u8"',
    ].join("\n");

    const rewritten = rewriteHlsPlaylist(
      playlist,
      "https://cdn.example/master.m3u8",
      "https://api.example",
    );

    expect(rewritten.match(/DEFAULT=YES/g)).toHaveLength(1);
    expect(rewritten.match(/AUTOSELECT=YES/g)).toHaveLength(1);
    expect(rewritten).toContain('NAME="English",DEFAULT=YES');
  });

  test("leaves an existing default audio rendition alone", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",DEFAULT=NO,URI="en.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Hindi",DEFAULT=YES,URI="hi.m3u8"',
    ].join("\n");

    const rewritten = rewriteHlsPlaylist(
      playlist,
      "https://cdn.example/master.m3u8",
      "https://api.example",
    );

    expect(rewritten).toContain('NAME="English",DEFAULT=NO');
    expect(rewritten).toContain('NAME="Hindi",DEFAULT=YES');
  });
});

describe("fetchVideo", () => {
  const originalFetch = globalThis.fetch;

  const stubFetch = (impl: typeof fetch) => {
    globalThis.fetch = impl;
    return () => {
      globalThis.fetch = originalFetch;
    };
  };

  test("keeps streaming a body that outlives the header timeout", async () => {
    let signal: AbortSignal | null | undefined;
    const restore = stubFetch((async (_input, init) => {
      signal = init?.signal;
      const body = new ReadableStream({
        start(controller) {
          setTimeout(() => {
            controller.enqueue(new TextEncoder().encode("ok"));
            controller.close();
          }, 80);
        },
      });
      return new Response(body);
    }) as typeof fetch);

    try {
      const response = await fetchVideo(
        "https://cdn.example/movie.mp4",
        "bytes=0-",
        null,
        10,
      );
      expect(await response.text()).toBe("ok");
      expect(signal?.aborted).toBe(false);
    } finally {
      restore();
    }
  });

  test("fails when the upstream never sends headers", async () => {
    const restore = stubFetch(((input, init) => {
      if (String(input).includes("127.0.0.1")) return originalFetch(input, init);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      });
    }) as typeof fetch);

    try {
      await expect(
        fetchVideo("https://cdn.example/stalled.mp4", null, null, 10),
      ).rejects.toThrow();
    } finally {
      restore();
    }
  });
});

describe("srtToVtt", () => {
  test("converts SRT timestamps and adds the WEBVTT header", () => {
    const srt = "1\n00:00:01,000 --> 00:00:03,000\nHello\n";
    expect(srtToVtt(srt)).toBe(
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nHello\n",
    );
  });

  test("does not double-prefix an existing WEBVTT document", () => {
    const vtt = "WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n";
    expect(srtToVtt(vtt)).toBe(vtt);
  });
});
