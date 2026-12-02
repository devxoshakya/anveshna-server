// Copy into a project with anime-sdk installed. Explicit opt-in to live calls.
if (!process.argv.includes('--live')) {
  console.log('No requests sent. Run with --live to check public AniList metadata.');
  process.exit(0);
}
const { AnilistMeta, FetchTransport, HttpClient } = await import('anime-sdk');
const meta = new AnilistMeta(new HttpClient({
  transport: new FetchTransport(), timeoutMs: 5_000, retry: { maxAttempts: 2 },
}));
try {
  const results = await meta.search('Cowboy Bebop', { signal: AbortSignal.timeout(10_000) });
  if (!Array.isArray(results) || !results.some(r => r.id === 'anilist:1')) throw new Error('Expected catalogue title missing');
  const info = await meta.fetchMediaInfo('anilist:1', { signal: AbortSignal.timeout(10_000) });
  if (info.id !== 'anilist:1' || !info.title) throw new Error('Unexpected metadata shape');
  console.log('PASS: public metadata search + details (Node only).');
} catch (error) {
  console.error('FAIL: catalogue smoke test:', error instanceof Error ? error.name : 'unknown');
  process.exitCode = 1;
}
