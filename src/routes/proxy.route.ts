import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import {
  instrumentStreamedResponse,
  proxyFailureReason,
  recordProxyBytes,
  recordProxyFailure,
  recordProxyRequest,
  type ProxyRoute,
} from "../lib/metrics";
import { requestBaseUrl } from "../lib/url";
import { providerLimit, streamLimit } from "../lib/limiter";
import { validateQuery } from "../lib/validate";
import { ErrorSchema } from "../schemas/error";
import {
  proxyQuerySchema,
  proxyVideoQuerySchema,
} from "../schemas/params";
import {
  fetchText,
  fetchVideo,
  rewriteHlsPlaylist,
  srtToVtt,
} from "../services/proxy";

export const proxyRoutes = new Hono();

/** One success/error observation and one duration per proxy request. */
function proxyTimer(route: ProxyRoute) {
  const started = performance.now();
  const seconds = () => (performance.now() - started) / 1_000;

  return {
    started,
    success(bytes = 0) {
      recordProxyRequest(route, "success", seconds());
      recordProxyBytes(route, bytes);
    },
    failure(error: unknown) {
      recordProxyRequest(route, "error", seconds());
      recordProxyFailure(route, proxyFailureReason(error));
    },
  };
}

proxyRoutes.get(
  "/hls",
  describeRoute({
    tags: ["Proxy"],
    summary: "Proxy and rewrite an HLS playlist",
    description:
      "Fetches an upstream m3u8 with the provider referer, rewrites every segment, key, map and rendition URI through this API, and returns it with CORS enabled.",
    responses: {
      200: { description: "Rewritten HLS playlist" },
      400: {
        description: "Invalid URL",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "Upstream fetch failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateQuery(proxyQuerySchema),
  async (c) => {
    const { url, ref } = c.req.valid("query");
    const timer = proxyTimer("hls");
    try {
      const playlist = await providerLimit.run(() => fetchText(url, ref));
      const rewritten = rewriteHlsPlaylist(
        playlist,
        url,
        requestBaseUrl(c),
        ref,
      );
      c.header("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
      c.header("Cache-Control", "public, max-age=30");
      timer.success(Buffer.byteLength(rewritten));
      return c.body(rewritten);
    } catch (error) {
      timer.failure(error);
      return c.json(
        {
          error: {
            code: "UPSTREAM_ERROR",
            message: error instanceof Error ? error.message : "HLS fetch failed",
          },
        },
        502,
      );
    }
  },
);

proxyRoutes.get(
  "/subtitle",
  describeRoute({
    tags: ["Proxy"],
    summary: "Proxy and normalize a subtitle track",
    description:
      "Fetches SRT/VTT text with the provider referer, converts SRT to WEBVTT, and returns it with the correct content type for <track>.",
    responses: {
      200: { description: "WEBVTT subtitle" },
      400: {
        description: "Invalid URL",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "Upstream fetch failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateQuery(proxyQuerySchema),
  async (c) => {
    const { url, ref } = c.req.valid("query");
    const timer = proxyTimer("subtitle");
    try {
      const text = await providerLimit.run(() => fetchText(url, ref));
      const vtt = srtToVtt(text);
      c.header("Content-Type", "text/vtt; charset=utf-8");
      c.header("Cache-Control", "public, max-age=3600");
      timer.success(Buffer.byteLength(vtt));
      return c.body(vtt);
    } catch (error) {
      timer.failure(error);
      return c.json(
        {
          error: {
            code: "UPSTREAM_ERROR",
            message:
              error instanceof Error ? error.message : "Subtitle fetch failed",
          },
        },
        502,
      );
    }
  },
);

proxyRoutes.get(
  "/segment",
  describeRoute({
    tags: ["Proxy"],
    summary: "Proxy an HLS segment, key or init map",
    description:
      "Passes binary HLS resources through untouched. This is separate from the playlist proxy because rewriting a .ts/.m4s segment or encryption key as an m3u8 would corrupt it.",
    responses: {
      200: { description: "Binary segment or key" },
      206: { description: "Partial binary segment" },
      400: {
        description: "Invalid URL",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "Upstream fetch failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateQuery(proxyVideoQuerySchema),
  async (c) => {
    const { url, ref } = c.req.valid("query");
    const timer = proxyTimer("segment");
    const release = await streamLimit.acquire();
    let upstream: Response;
    try {
      upstream = await fetchVideo(url, c.req.header("range"), ref);
    } catch (error) {
      release();
      timer.failure(error);
      return c.json(
        {
          error: {
            code: "UPSTREAM_ERROR",
            message:
              error instanceof Error ? error.message : "Segment fetch failed",
          },
        },
        502,
      );
    }

    const headers = new Headers();
    for (const name of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified",
    ]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set(
      "Cache-Control",
      upstream.headers.get("cache-control") ?? "public, max-age=300",
    );
    headers.set("Access-Control-Allow-Origin", "*");
    timer.success();
    return instrumentStreamedResponse(
      "segment",
      new Response(upstream.body, {
        status: upstream.status,
        headers,
      }),
      timer.started,
      release,
    );
  },
);

proxyRoutes.get(
  "/video",
  describeRoute({
    tags: ["Proxy"],
    summary: "Proxy a direct video source",
    description:
      "Passes the Range header through to the upstream MP4 and streams the response back, preserving status and range headers.",
    responses: {
      200: { description: "Video bytes" },
      206: { description: "Partial video bytes" },
      400: {
        description: "Invalid URL",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
      502: {
        description: "Upstream fetch failed",
        content: { "application/json": { schema: resolver(ErrorSchema) } },
      },
    },
  }),
  validateQuery(proxyVideoQuerySchema),
  async (c) => {
    const { url, ref } = c.req.valid("query");
    const timer = proxyTimer("video");
    const release = await streamLimit.acquire();
    let upstream: Response;
    try {
      upstream = await fetchVideo(url, c.req.header("range"), ref);
    } catch (error) {
      release();
      timer.failure(error);
      return c.json(
        {
          error: {
            code: "UPSTREAM_ERROR",
            message: error instanceof Error ? error.message : "Video fetch failed",
          },
        },
        502,
      );
    }

    const headers = new Headers();
    for (const name of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "cache-control",
      "etag",
      "last-modified",
    ]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("Access-Control-Allow-Origin", "*");
    timer.success();
    return instrumentStreamedResponse(
      "video",
      new Response(upstream.body, {
        status: upstream.status,
        headers,
      }),
      timer.started,
      release,
    );
  },
);
