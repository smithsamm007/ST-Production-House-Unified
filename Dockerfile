# syntax=docker/dockerfile:1.7
# ST Production House — Multi-Target Cloud Container Definitions (G12)
# Separates lightweight control-plane/scheduler/watchdog planes from heavy
# media-worker runtime (ffmpeg + ffprobe + espeak-ng).
# No third-party music, fonts, stock media, or model weights are bundled (Rule 12).

FROM node:22-bookworm-slim AS frontend-builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---------------------------------------------------------------------------
# Target 1: Persistent Control Plane (HTTPS behind proxy, Owner Console + API)
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS control-plane
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=frontend-builder /app/dist ./dist
COPY package.json server.js ./
COPY src ./src
COPY sql ./sql
COPY public ./public
COPY scripts/backup_restore_drill.mjs ./scripts/backup_restore_drill.mjs
RUN chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]

# ---------------------------------------------------------------------------
# Target 2: Independent Cloud Scheduler Plane
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS scheduler
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY sql ./sql
RUN chown -R node:node /app
USER node
CMD ["node", "src/runtime/schedulerEntrypoint.js"]

# ---------------------------------------------------------------------------
# Target 3: Isolated Production & Media Worker Plane (ffmpeg + espeak-ng)
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS media-worker
ENV NODE_ENV=production \
    STPH_MEDIA_ROOT=/var/lib/stph/media
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       ffmpeg \
       espeak-ng \
       ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /var/lib/stph/media \
  && chown -R node:node /var/lib/stph /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY sql ./sql
COPY scripts ./scripts
RUN chown -R node:node /app
USER node
CMD ["node", "src/runtime/workerEntrypoint.js"]

# ---------------------------------------------------------------------------
# Target 4: Cloud Watchdog & Automatic Lease Recovery Reconciler
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS watchdog
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY sql ./sql
RUN chown -R node:node /app
USER node
CMD ["node", "src/runtime/watchdogEntrypoint.js"]
