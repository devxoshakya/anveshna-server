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
): string {
  return `${baseUrl}/api/proxy/video?url=${encodeURIComponent(url)}`;
}

/**
 * Rewrite every URI in an HLS playlist through the local proxy. This handles
 * variants, segments, encryption keys, init maps and alternate audio/subtitle
 * renditions. Relative URIs are resolved against the playlist URL first.
 */
export function rewriteHlsPlaylist(
  playlist: string,
  sourceUrl: string,
  baseUrl: string,
  referer?: string | null,
): string {
  const base = new URL(sourceUrl);
  const proxied = (uri: string) =>
    proxyHlsUrl(baseUrl, new URL(uri, base).toString(), referer);

  let hasDefaultAudio = false;
  for (const line of playlist.split(/\r?\n/)) {
    if (
      line.includes("#EXT-X-MEDIA:TYPE=AUDIO") &&
      line.includes("DEFAULT=YES")
    ) {
      hasDefaultAudio = true;
      break;
    }
  }

  let firstAudioMarked = false;

  return playlist
    .split(/\r?\n/)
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
        return processed.replace(
          /URI="([^"]+)"/g,
          (_match, uri: string) => `URI="${proxied(uri)}"`,
        );
      }

      if (processed.trim().startsWith("#")) return processed;
      return proxied(trimmed);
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
  const response = await fetch(url, {
    headers: upstreamHeaders(referer),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Upstream responded with ${response.status}`);
  }

  return response.text();
}

export async function fetchVideo(
  url: string,
  range?: string | null,
): Promise<Response> {
  const headers = upstreamHeaders(null);
  if (range) {
    (headers as Record<string, string>).Range = range;
  }

  return fetch(url, {
    headers,
    signal: AbortSignal.timeout(30_000),
  });
}
