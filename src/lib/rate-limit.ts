import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { rateLimiter } from "hono-rate-limiter";
import { recordRateLimit } from "./metrics";

const WINDOW_MS = 60_000;

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Client address. Forwarded headers are attacker-controlled unless the
 * immediate peer is a configured reverse proxy, so they are ignored by default.
 * `TRUSTED_PROXY_IPS` accepts exact addresses and prefix wildcards such as
 * `172.18.*`.
 */
function clientAddress(c: Context): string | null {
  let peer: string | null = null;
  try {
    peer = getConnInfo(c).remote.address ?? null;
  } catch {
    // app.request() in tests has no socket; do not throttle unknown clients.
    return null;
  }

  if (process.env.TRUST_PROXY === "1" && isTrustedProxy(peer)) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
    const realIp = c.req.header("x-real-ip")?.trim();
    if (realIp) return realIp;
  }

  return peer;
}

function isTrustedProxy(address: string | null): boolean {
  if (!address) return false;
  const configured = (process.env.TRUSTED_PROXY_IPS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  return configured.some((entry) =>
    entry.endsWith("*")
      ? address.startsWith(entry.slice(0, -1))
      : entry === address,
  );
}

function limiter(scope: string, maxPerMinute: number) {
  return rateLimiter({
    windowMs: WINDOW_MS,
    limit: maxPerMinute,
    standardHeaders: "draft-6",
    keyGenerator: (c) => clientAddress(c) ?? "unknown",
    // No socket (tests, diagnostics) means no reliable identity.
    skip: (c) => clientAddress(c) === null,
    message: () => {
      recordRateLimit(scope);
      return {
        error: {
          code: "RATE_LIMITED",
          message: `Too many requests for ${scope}; retry after the window.`,
        },
      };
    },
  });
}

export const browseRateLimit = limiter(
  "browse",
  envInt("RATE_LIMIT_BROWSE_PER_MIN", 300),
);

export const animeRateLimit = limiter(
  "anime",
  envInt("RATE_LIMIT_ANIME_PER_MIN", 120),
);

export const proxyRateLimit = limiter(
  "proxy",
  envInt("RATE_LIMIT_PROXY_PER_MIN", 1_200),
);
