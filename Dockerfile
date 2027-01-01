# Stage 1: Build server, dashboard, and single-file bundle
FROM node:24-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.web.json vite.config.ts ./
COPY scripts ./scripts
COPY src ./src
COPY assets ./assets

RUN npm run build

# Stage 2: Minimal production runtime (uses built-in node:sqlite, zero native addons)
FROM node:24-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4100 \
    DATA_DIR=/app/data \
    DATABASE_PATH=/app/data/cinnabargate.db \
    WEB_DIST_DIR=/app/dist/web

COPY --from=builder /app/dist/server-bundle/index.cjs ./server.cjs
COPY --from=builder /app/dist/web ./dist/web

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 4100

VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4100) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.cjs"]
