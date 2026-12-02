import { describe, expect, test } from "bun:test";
import CryptoJS from "crypto-js";
import {
  createAbyssSegmentToken,
  decodeAbyssProxySource,
  decryptAesCbc,
  extractSubtitlesFromText,
  unpackPacked,
} from "../../src/providers/desidub";

describe("unpackPacked", () => {
  test("decodes a Dean Edwards packed payload", () => {
    const packed =
      "eval(function(p,a,c,k,e,d){e=function(c){return c};if(!''.replace(/^/,String)){while(c--)d[e(c)]=k[c]||e(c);return p}('0 1',62,2,'hello|world'.split('|'),0,{}))";

    expect(unpackPacked(packed)).toBe("hello world");
  });

  test("returns an empty string for unpacked input", () => {
    expect(unpackPacked("not packed")).toBe("");
  });
});

describe("decryptAesCbc", () => {
  test("round-trips an AES-128-CBC payload", () => {
    const key = CryptoJS.enc.Utf8.parse("kiemtienmua911ca");
    const iv = CryptoJS.enc.Utf8.parse("1234567890oiuytr");
    const encrypted = CryptoJS.AES.encrypt("m3u8-url", key, {
      iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    });

    expect(decryptAesCbc(encrypted.ciphertext.toString())).toBe("m3u8-url");
  });

  test("returns an empty string for invalid ciphertext", () => {
    expect(decryptAesCbc("not-hex")).toBe("");
  });
});

describe("extractSubtitlesFromText", () => {
  test("detects languages, removes thumbnails and deduplicates", () => {
    const text = [
      '{"file":"https://cdn.example/hin.vtt"}',
      '{"file":"https://cdn.example/eng.srt"}',
      '{"file":"https://cdn.example/eng.srt"}',
      '{"file":"https://cdn.example/thumb-1.vtt"}',
      '{"file":"https://cdn.example/jpn.vtt"}',
    ].join("\n");

    expect(extractSubtitlesFromText(text)).toEqual([
      {
        lang: "Hindi",
        url: "https://cdn.example/hin.vtt",
        default: false,
      },
      {
        lang: "English",
        url: "https://cdn.example/eng.srt",
        default: true,
      },
      {
        lang: "Japanese",
        url: "https://cdn.example/jpn.vtt",
        default: false,
      },
    ]);
  });

  test("returns an empty list when there are no subtitle URLs", () => {
    expect(extractSubtitlesFromText("no tracks here")).toEqual([]);
  });
});

describe("Abyss helpers", () => {
  test("decodes a base64url abyss source", () => {
    const source = {
      type: "abyss" as const,
      embedUrl: "https://abyss.example/embed",
      md5Id: 1,
      resId: 2,
      size: 3,
      label: "720p",
      codec: "h264",
      domain: "cdn.example",
    };
    const url = `abyss://${Buffer.from(JSON.stringify(source), "utf8").toString("base64url")}`;

    expect(decodeAbyssProxySource(url)).toEqual(source);
  });

  test("rejects malformed or non-abyss sources", () => {
    expect(decodeAbyssProxySource("https://cdn.example/a.mp4")).toBeNull();
    expect(decodeAbyssProxySource("abyss://not-json")).toBeNull();
    expect(
      decodeAbyssProxySource(
        `abyss://${Buffer.from(JSON.stringify({ type: "other" }), "utf8").toString("base64url")}`,
      ),
    ).toBeNull();
  });

  test("creates a deterministic base64 token without padding", () => {
    const first = createAbyssSegmentToken("/segment/1.ts", 1024);
    const second = createAbyssSegmentToken("/segment/1.ts", 1024);

    expect(first).toBe(second);
    expect(first.length).toBeGreaterThan(0);
    expect(first).not.toContain("=");
  });
});
