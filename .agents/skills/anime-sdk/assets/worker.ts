import { AnilistMeta, FetchTransport, HttpClient } from 'anime-sdk';

// Public metadata only. Add gateway rate limits and cache according to traffic.
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    if (url.pathname === '/health') return Response.json({ ok: true });
    if (!['/search', '/info', '/trending'].includes(url.pathname)) {
      return Response.json({ error: 'Not found' }, { status: 404 });
    }
    const q = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ');
    const id = url.searchParams.get('id') ?? '';
    if ((url.pathname === '/search' && (!q || q.length > 100)) ||
        (url.pathname === '/info' && !/^anilist:[1-9]\d{0,14}$/.test(id))) {
      return Response.json({ error: 'Invalid query or AniList ID' }, { status: 400 });
    }
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]);
    const meta = new AnilistMeta(new HttpClient({
      transport: new FetchTransport(), timeoutMs: 5_000, retry: { maxAttempts: 2 },
    }));
    try {
      const data = url.pathname === '/search' ? (await meta.search(q, { signal })).slice(0, 20)
        : url.pathname === '/info' ? await meta.fetchMediaInfo(id, { signal })
        : await meta.browse('trending', { catalogType: 'ANIME', perPage: 12, signal });
      return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      const status = signal.aborted ? 504 : 502;
      // Do not log raw upstream URLs, credentials or query strings.
      console.warn('catalogue_failure', { status, name: error instanceof Error ? error.name : 'unknown' });
      return Response.json({ error: 'Catalogue temporarily unavailable' }, { status });
    }
  },
};
