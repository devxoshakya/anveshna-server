import { AnilistMeta, FetchTransport, HttpClient, MappingClient } from 'anime-sdk';
import { createPublicCache } from './node-cache.js';

const cache = createPublicCache();
const http = new HttpClient({ transport: new FetchTransport(), timeoutMs: 5_000, retry: { maxAttempts: 2 } });
const meta = new AnilistMeta(http, { mappingClient: new MappingClient(http, { cache }) });

export async function searchCatalogue(query: string, signal?: AbortSignal) {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q || q.length > 100) throw new Error('Invalid search query');
  const deadline = signal ? AbortSignal.any([signal, AbortSignal.timeout(8_000)]) : AbortSignal.timeout(8_000);
  deadline.throwIfAborted();
  const key = `app:search:v1:${JSON.stringify(q)}`;
  const cached = await cache.get(key) as Awaited<ReturnType<typeof meta.search>> | undefined;
  if (cached !== undefined) return cached;
  const results = (await meta.search(q, { signal: deadline })).slice(0, 20);
  if (results.length) await cache.set(key, results);
  return results; // mixed catalogue search; filter by catalogType if app requires anime only
}
