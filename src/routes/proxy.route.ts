import { Hono } from "hono";
import { describeRoute, resolver } from "hono-openapi";
import { requestBaseUrl } from "../lib/url";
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
    try {
      const playlist = await fetchText(url, ref);
      const rewritten = rewriteHlsPlaylist(
        playlist,
        url,
        requestBaseUrl(c),
        ref,
      );
      c.header("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
      c.header("Cache-Control", "public, max-age=30");
      return c.body(rewritten);
    } catch (error) {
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
    try {
      const text = await fetchText(url, ref);
      c.header("Content-Type", "text/vtt; charset=utf-8");
      c.header("Cache-Control", "public, max-age=3600");
      return c.body(srtToVtt(text));
    } catch (error) {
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
    try {
      const upstream = await fetchVideo(url, c.req.header("range"), ref);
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
      return new Response(upstream.body, {
        status: upstream.status,
        headers,
      });
    } catch (error) {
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
    try {
      const upstream = await fetchVideo(url, c.req.header("range"), ref);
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
      return new Response(upstream.body, {
        status: upstream.status,
        headers,
      });
    } catch (error) {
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
  },
);
