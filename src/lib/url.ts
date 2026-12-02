import type { Context } from "hono";

/**
 * Public origin used when generating proxy URLs. Behind a reverse proxy or
 * Docker port mapping, PUBLIC_BASE_URL is the reliable value; otherwise fall
 * back to the forwarded headers and finally the request URL.
 */
export function requestBaseUrl(c: Context): string {
  const configured = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (configured) return configured;

  const forwardedProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  const forwardedHost = c.req.header("x-forwarded-host")?.split(",")[0]?.trim();
  const requestUrl = new URL(c.req.url);

  return `${forwardedProto || requestUrl.protocol.replace(":", "")}://${
    forwardedHost || c.req.header("host") || requestUrl.host
  }`;
}
