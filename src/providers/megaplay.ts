import axios from 'axios';
import { currentLogger } from '../lib/logger';
import { trackProviderCall } from '../lib/metrics';
import { resolveMegaPlayPlayer } from './anikoto';
import { cacheGet, cacheSet } from './cache';

export interface MegaPlayStream {
  embedUrl: string;
  m3u8: string | null;
  referer?: string;
  subtitles: { lang: string; url: string; default?: boolean }[];
  serverName: string;
  type: 'hls' | 'iframe';
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export type MegaPlayAvailability = {
  sub: boolean;
  dub: boolean;
};

/** MegaPlay is ID-native: it keys players by MAL ID when present, else AniList. */
function playerTarget(
  malId: number | null | undefined,
  anilistId: number | null | undefined,
): { kind: 'mal' | 'ani'; id: number } | null {
  if (malId && Number.isInteger(Number(malId)) && Number(malId) > 0) {
    return { kind: 'mal', id: Number(malId) };
  }
  if (
    anilistId &&
    Number.isInteger(Number(anilistId)) &&
    Number(anilistId) > 0
  ) {
    return { kind: 'ani', id: Number(anilistId) };
  }
  return null;
}

function playerUrl(
  target: { kind: 'mal' | 'ani'; id: number },
  episode: number,
  type: 'sub' | 'dub',
): string {
  return `https://megaplay.buzz/stream/${target.kind}/${target.id}/${episode}/${type}`;
}

/**
 * Check whether MegaPlay has a player for one episode/audio type. The player
 * page answers 200 with `<title>File N - MegaPlay</title>` when the episode
 * exists and a generic error page otherwise, so the title is the availability
 * signal. Only the HTML page is fetched; resolving the stream is left to the
 * stream endpoint.
 */
async function hasPlayer(
  target: { kind: 'mal' | 'ani'; id: number },
  episode: number,
  type: 'sub' | 'dub',
): Promise<boolean> {
  const key = `megaplay:available:${target.kind}:${target.id}:${episode}:${type}`;
  const cached = cacheGet<{ available: boolean }>(key);
  if (cached) return cached.available;

  try {
    const response = await trackProviderCall(
      'megaplay',
      'availability',
      () =>
        axios.get<string>(playerUrl(target, episode, type), {
          headers: {
            'User-Agent': UA,
            Accept:
              'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            Referer: 'https://megaplay.buzz/',
          },
          timeout: 8000,
        }),
    );
    const html = typeof response.data === 'string' ? response.data : '';
    const available = /<title>[^<]*File\s+\d+/i.test(html);
    cacheSet(key, { available }, 'episodes');
    return available;
  } catch {
    // A hard failure is not cached so a transient MegaPlay outage does not
    // mark every episode unavailable for the whole episode-cache TTL.
    return false;
  }
}

/**
 * Episode count/availability source for the episode list. MegaPlay exposes no
 * episode-list endpoint, so the list is built from its episode range and each
 * entry's sub/dub availability is confirmed against the player page.
 */
export async function getMegaPlayEpisodeAvailability(
  malId: number | null | undefined,
  anilistId: number | null | undefined,
  episode: number,
): Promise<MegaPlayAvailability | null> {
  if (!Number.isInteger(episode) || episode < 1) return null;
  const target = playerTarget(malId, anilistId);
  if (!target) return null;

  const [sub, dub] = await Promise.all([
    hasPlayer(target, episode, 'sub'),
    hasPlayer(target, episode, 'dub'),
  ]);
  return { sub, dub };
}

/** Fetch the direct MAL/AniList player endpoint and resolve its player page. */
export async function getMegaPlayStream(
  malId: number | null | undefined,
  anilistId: number | null | undefined,
  episode: number,
  language: 'sub' | 'dub' | 'raw'
): Promise<MegaPlayStream | null> {
  if (!Number.isInteger(episode) || episode < 1) return null;
  const target = playerTarget(malId, anilistId);
  if (!target) return null;

  const url = `https://megaplay.buzz/stream/${target.kind}/${target.id}/${episode}/${encodeURIComponent(language)}`;
  return trackProviderCall('megaplay', 'stream_resolve', async () => {
    try {
      const response = await axios.get<string>(url, {
        headers: {
          'User-Agent': UA,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: 'https://megaplay.buzz/',
        },
        timeout: 12000,
        maxRedirects: 5,
      });
      const finalUrl = (response.request as any)?.res?.responseUrl || url;
      const html = typeof response.data === 'string' ? response.data : '';
      if (!html || !/<html|<iframe|<title/i.test(html)) return null;

      // The shared extractor fetches the player itself and decrypts the returned
      // sources.enc payload, including any required playback URL token.
      const stream = await resolveMegaPlayPlayer(finalUrl);
      if (!stream) return null;
      return { ...stream, embedUrl: stream.embedUrl || finalUrl };
    } catch (error: any) {
      // No player URL here: it is a provider address and may carry a token.
      currentLogger().warn(
        {
          provider: 'megaplay',
          status: error?.response?.status,
          error: error?.message || String(error),
        },
        'megaplay_player_resolution_failed',
      );
      return null;
    }
  });
}
