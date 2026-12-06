import axios, { AxiosInstance } from 'axios';
import { instrumentAxiosClient, type ProviderName } from '../lib/metrics';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Creates an axios instance tuned for scraping one provider origin. Providers
// that sit behind an interactive challenge are not supported: every shipped
// provider answers plain HTTP requests. Pass a provider name to attach metrics
// at the HTTP boundary; Anikoto's inner CDN calls are measured at the
// extraction operation instead so they are not misattributed.
export function makeClient(
  baseURL: string,
  referer: string,
  provider?: ProviderName,
  extra?: Record<string, string>,
): AxiosInstance {
  const client = axios.create({
    baseURL,
    timeout: 15000,
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': referer,
      'Origin': new URL(referer).origin,
      'X-Requested-With': 'XMLHttpRequest',
      ...extra,
    },
  });

  if (provider) instrumentAxiosClient(client, provider);
  return client;
}

export function makeAjaxClient(
  baseURL: string,
  referer: string,
  provider?: ProviderName,
  extra?: Record<string, string>,
): AxiosInstance {
  return makeClient(baseURL, referer, provider, {
    'Accept': 'application/json, text/javascript, */*; q=0.01',
    ...extra,
  });
}

export const anilistClient = axios.create({
  baseURL: 'https://graphql.anilist.co',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Origin': 'https://anilist.co',
    'Referer': 'https://anilist.co/',
  },
});

instrumentAxiosClient(anilistClient, 'anilist');
