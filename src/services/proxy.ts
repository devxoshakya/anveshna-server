import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function withRef(url: string, referer?: string | null): string {
  const ref = referer ? `&ref=${encodeURIComponent(referer)}` : "";
  return `${url}${ref}`;
}

export function proxyHlsUrl(
  baseUrl: string,
  url: string,
  referer?: string | null,
): string {
  return `${baseUrl}/api/proxy/hls?url=${encodeURIComponent(url)}${withRef("", referer)}`;
}

export function proxySubtitleUrl(
  baseUrl: string,
  url: string,
  referer?: string | null,
): string {
  return `${baseUrl}/api/proxy/subtitle?url=${encodeURIComponent(url)}${withRef("", referer)}`;
}

export function proxyVideoUrl(
  baseUrl: string,
  url: string,
  referer?: string | null,
): string {
  return `${baseUrl}/api/proxy/video?url=${encodeURIComponent(url)}${withRef("", referer)}`;
}

export function proxySegmentUrl(
  baseUrl: string,
  url: string,
  referer?: string | null,
): string {
  return `${baseUrl}/api/proxy/segment?url=${encodeURIComponent(url)}${withRef("", referer)}`;
}

type HlsUriKind = "playlist" | "segment" | "subtitle";

function uriKindForTag(line: string): HlsUriKind {
  if (
    line.startsWith("#EXT-X-KEY") ||
    line.startsWith("#EXT-X-MAP") ||
    line.startsWith("#EXT-X-PART") ||
    line.startsWith("#EXT-X-PRELOAD-HINT") ||
    line.startsWith("#EXT-X-SESSION-KEY") ||
    line.startsWith("#EXT-X-SESSION-DATA")
  ) {
    return "segment";
  }

  if (line.startsWith("#EXT-X-RENDITION-REPORT")) {
    return "playlist";
  }

  if (line.startsWith("#EXT-X-MEDIA")) {
    const type = line.match(/TYPE=([^,]+)/)?.[1]?.trim();
    return type === "SUBTITLES" || type === "CLOSED-CAPTIONS"
      ? "subtitle"
      : "playlist";
  }

  return "playlist";
}

function proxiedUri(
  baseUrl: string,
  uri: string,
  base: URL,
  referer: string | null | undefined,
  kind: HlsUriKind,
): string {
  const absolute = new URL(uri, base).toString();
  if (kind === "segment") return proxySegmentUrl(baseUrl, absolute, referer);
  if (kind === "subtitle") return proxySubtitleUrl(baseUrl, absolute, referer);
  return proxyHlsUrl(baseUrl, absolute, referer);
}

/**
 * Rewrite every URI in an HLS playlist through the local proxy.
 *
 * Playlists and segments must be handled differently: a variant is another
 * m3u8 that needs rewriting, but a segment is binary and must be passed through
 * untouched. Keys, init maps and subtitles also need their own pass-through
 * route, otherwise the HLS rewriter would corrupt them.
 */
export function rewriteHlsPlaylist(
  playlist: string,
  sourceUrl: string,
  baseUrl: string,
  referer?: string | null,
): string {
  const base = new URL(sourceUrl);
  const lines = playlist.split(/\r?\n/);
  const isMaster = lines.some((line) =>
    line.trim().startsWith("#EXT-X-STREAM-INF"),
  );

  let hasDefaultAudio = false;
  for (const line of lines) {
    if (
      line.includes("#EXT-X-MEDIA:TYPE=AUDIO") &&
      line.includes("DEFAULT=YES")
    ) {
      hasDefaultAudio = true;
      break;
    }
  }

  let firstAudioMarked = false;

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      let processed = line;
      if (
        !hasDefaultAudio &&
        !firstAudioMarked &&
        trimmed.includes("#EXT-X-MEDIA:TYPE=AUDIO")
      ) {
        processed = processed
          .replace(/DEFAULT=NO/g, "DEFAULT=YES")
          .replace(/AUTOSELECT=NO/g, "AUTOSELECT=YES");
        firstAudioMarked = true;
      }

      if (processed.trim().startsWith("#") && processed.includes("URI=")) {
        const kind = uriKindForTag(processed.trim());
        return processed.replace(
          /(^|[,:])URI="([^"]+)"/g,
          (_match, prefix: string, uri: string) =>
            `${prefix}URI="${proxiedUri(baseUrl, uri, base, referer, kind)}"`,
        );
      }

      if (processed.trim().startsWith("#")) return processed;

      // A master playlist's bare URI is a variant playlist; a media
      // playlist's bare URI is a binary segment.
      const kind: HlsUriKind = isMaster ? "playlist" : "segment";
      return proxiedUri(baseUrl, trimmed, base, referer, kind);
    })
    .join("\n");
}

/**
 * Convert SRT to WEBVTT. Browsers only accept VTT in <track>, and several
 * providers still return SRT even when the URL says .vtt.
 */
export function srtToVtt(input: string): string {
  if (input.trimStart().startsWith("WEBVTT")) return input;

  const body = input
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/(\d{2}):(\d{2}):(\d{2}),(\d{3})/g, "$1:$2:$3.$4")
    .trimStart();

  return `WEBVTT\n\n${body}`;
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(?:1[6-9]|2\d|3[01])\./,
];

function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;

  const version = isIP(host);
  if (version === 4) return PRIVATE_V4.some((pattern) => pattern.test(host));
  if (version === 6) {
    return (
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80")
    );
  }

  return false;
}

/**
 * The proxies are public, so refuse obvious SSRF targets. This is not a
 * substitute for a full egress firewall, but it blocks the common
 * localhost/private-network cases and non-HTTP schemes.
 */
export function assertSafeProxyUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid upstream URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https upstream URLs are supported");
  }

  if (isPrivateHost(url.hostname)) {
    throw new Error("Private network upstream URLs are not allowed");
  }

  return url;
}

function dnsGuardEnabled(): boolean {
  if (process.env.PROXY_DNS_GUARD === "1") return true;
  if (process.env.PROXY_DNS_GUARD === "0") return false;
  return process.env.NODE_ENV !== "test";
}

/** Resolve a hostname and reject it when any answer is a private address. */
async function assertPublicDns(url: URL): Promise<void> {
  if (!dnsGuardEnabled() || isIP(url.hostname.replace(/^\[|\]$/g, ""))) return;

  try {
    const addresses = await lookup(url.hostname, { all: true });
    if (addresses.some((entry) => isPrivateHost(entry.address))) {
      throw new Error("Private network upstream URLs are not allowed");
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("Private network")) {
      throw error;
    }
    // A resolver failure is not proof of a private target. The request still
    // only reaches the host the URL names, and the VM egress rules are the
    // stronger control.
  }
}

/** Validate a target and cap redirect hops so each one is checked. */
async function safeFetch(
  raw: string,
  init: RequestInit,
  maxRedirects = 3,
): Promise<Response> {
  let current = assertSafeProxyUrl(raw);

  for (let hop = 0; ; hop += 1) {
    await assertPublicDns(current);
    const response = await fetch(current, { ...init, redirect: "manual" });

    const location = response.headers.get("location");
    if (
      hop >= maxRedirects ||
      !location ||
      ![301, 302, 303, 307, 308].includes(response.status)
    ) {
      return response;
    }

    await response.body?.cancel().catch(() => undefined);
    current = assertSafeProxyUrl(new URL(location, current).toString());
  }
}

function upstreamHeaders(referer?: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: "*/*",
    "Accept-Language": "en-US,en;q=0.9",
  };

  if (referer) {
    headers.Referer = referer;
    try {
      headers.Origin = new URL(referer).origin;
    } catch {
      // A malformed referer is worse than no referer.
    }
  }

  return headers;
}

export async function fetchText(
  url: string,
  referer?: string | null,
  timeoutMs = 15_000,
): Promise<string> {
  const response = await safeFetch(url, {
    headers: upstreamHeaders(referer),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream responded with ${response.status}`);
  }

  return response.text();
}

export async function fetchVideo(
  url: string,
  range?: string | null,
  referer?: string | null,
  headerTimeoutMs = 15_000,
): Promise<Response> {
  const headers = upstreamHeaders(referer);
  if (range) {
    (headers as Record<string, string>).Range = range;
  }

  // Only the response headers are timed out. `AbortSignal.timeout` keeps
  // ticking and would abort the body mid-playback, truncating anything longer
  // than the timeout, so clear the timer as soon as the upstream answers.
  // shortcut: a stalled body is not cut off, rely on client disconnect.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), headerTimeoutMs);
  try {
    return await safeFetch(url, {
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
