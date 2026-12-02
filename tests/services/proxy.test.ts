import { describe, expect, test } from "bun:test";
import {
  proxyHlsUrl,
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
  });
});

describe("rewriteHlsPlaylist", () => {
  test("rewrites relative variants, segments, keys and rendition URIs", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",DEFAULT=NO,URI="audio/en.m3u8"',
      "#EXT-X-STREAM-INF:BANDWIDTH=1000000,AUDIO=\"audio\"",
      "video/720p.m3u8",
      "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"",
      "#EXTINF:10,",
      "segments/1.ts",
      "#EXT-X-ENDLIST",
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
      "https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fpath%2Fsegments%2F1.ts&ref=https%3A%2F%2Fref.example%2F",
    );
    expect(rewritten).toContain(
      "URI=\"https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fpath%2Faudio%2Fen.m3u8&ref=https%3A%2F%2Fref.example%2F\"",
    );
    expect(rewritten).toContain(
      "URI=\"https://api.example/api/proxy/hls?url=https%3A%2F%2Fcdn.example%2Fpath%2Fkey.bin&ref=https%3A%2F%2Fref.example%2F\"",
    );
    expect(rewritten).not.toContain("segments/1.ts");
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
