import { createKeyv, type Keyv } from "@keyv/cloudflare-kv";

const DEFAULT_API_URL = "https://api.cloudflare.com/client/v4";

export type KvOptions = {
  accountId?: string;
  namespaceId?: string;
  apiToken?: string;
  url?: string;
  enabled?: boolean;
};

function firstNonEmpty(...values: Array<string | undefined>): string {
  return values.find((value) => Boolean(value?.trim()))?.trim() ?? "";
}

/**
 * Create a Keyv instance backed by the Cloudflare KV REST API. Returns null
 * when no token is configured (for example local development or tests), which
 * lets the cache fall back to its in-process L1 store instead of failing
 * requests.
 */
export function createKv(options: KvOptions = {}): Keyv | null {
  const enabled =
    options.enabled ??
    (process.env.NODE_ENV !== "test" && process.env.CACHE_DISABLED !== "1");

  const apiToken =
    options.apiToken === undefined
      ? firstNonEmpty(
          process.env.CF_API_TOKEN,
          process.env.CLOUDFLARE_API_TOKEN,
        )
      : options.apiToken.trim();

  if (!enabled || !apiToken) return null;

  const accountId = firstNonEmpty(
    options.accountId,
    process.env.CF_ACCOUNT_ID,
    process.env.CLOUDFLARE_ACCOUNT_ID,
  );
  const namespaceId = firstNonEmpty(
    options.namespaceId,
    process.env.CF_KV_NAMESPACE_ID,
    process.env.CLOUDFLARE_KV_NAMESPACE_ID,
  );

  if (!accountId || !namespaceId) {
    console.warn("cloudflare_kv_disabled", "Missing account or namespace ID.");
    return null;
  }

  try {
    return createKeyv({
      mode: "rest",
      accountId,
      namespaceId,
      apiToken,
      url: options.url ?? process.env.CF_API_URL ?? DEFAULT_API_URL,
    });
  } catch (error) {
    console.warn(
      "cloudflare_kv_disabled",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

export const kv = createKv();
