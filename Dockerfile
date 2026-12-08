# syntax=docker/dockerfile:1

# Run TypeScript directly with Bun; no build artifact or Node runtime is needed.
FROM oven/bun:1-alpine
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile

# Keep TLS roots available for HTTPS upstreams (AniList, providers, TMDB).
RUN apk add --no-cache ca-certificates

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --chown=bun:bun src ./src

USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/health" || exit 1

# --smol lowers the JIT heap ceiling for the 1 GB AMD host.
CMD ["bun", "--smol", "src/server.ts"]
