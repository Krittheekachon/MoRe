# syntax=docker/dockerfile:1.7
# Multi-stage production Dockerfile for MoRe (Next.js 16 + Prisma 7 + MediaPipe).
# Targets:
#   - migrator : lightweight DB migration, catalog seed, and doctor/IMU device provisioning runner
#   - imu      : lightweight non-root standalone IMU WebSocket Acceptor (port 3002)
#   - runner   : minimal non-root production Next.js standalone server (default)

# ==============================================================================
# Stage 1: deps — install exact dependencies from package-lock.json
# ==============================================================================
FROM node:22-bookworm-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# ==============================================================================
# Stage 2: builder — generate Prisma client, verify MediaPipe models, build Next
# ==============================================================================
FROM node:22-bookworm-slim AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_OUTPUT_STANDALONE=1
ENV MORE_DEMO_MODE=0
# Build-time placeholder only; real DATABASE_URL is injected at container runtime.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/more?schema=public"

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# 1. Generate Prisma 7 TypeScript client into src/generated/prisma
RUN npx --no-install prisma generate --config prisma7.config.ts

# 2. Provision SHA256-verified MediaPipe Pose Landmarker models (Full + Heavy) & WASM
RUN node scripts/setup-pose-assets.mjs

# 3. Compile standalone production bundle (.next/standalone)
RUN npm run build

# ==============================================================================
# Stage 3: migrator — one-shot container for DB migrations, seed & doctor setup
# ==============================================================================
FROM node:22-bookworm-slim AS migrator
WORKDIR /app

ENV NODE_ENV=production

# Prisma's schema/migration engine requires OpenSSL (libssl3) on Debian Bookworm.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install --no-save --no-audit --no-fund \
    prisma@7.10.0 \
    dotenv@18.0.5 \
    pg@8.23.1 \
  && npm cache clean --force

COPY prisma ./prisma
COPY prisma7.config.ts ./prisma7.config.ts
COPY scripts/create-doctor.mjs ./scripts/create-doctor.mjs
COPY scripts/create-imu-device.mjs ./scripts/create-imu-device.mjs
COPY src/lib/imu/protocol-core.mjs ./src/lib/imu/protocol-core.mjs
COPY src/lib/imu/ticket-core.mjs ./src/lib/imu/ticket-core.mjs

# Default command applies pending migrations and idempotently syncs exercise catalog.
CMD ["sh", "-c", "npx --no-install prisma migrate deploy --config prisma7.config.ts && node prisma/seed.mjs"]

# ==============================================================================
# Stage 4: imu — lightweight, non-root IMU WebSocket Acceptor (6-axis, 6 sensors)
# ==============================================================================
FROM node:22-bookworm-slim AS imu
WORKDIR /app

ENV NODE_ENV=production
ENV IMU_WS_HOST=0.0.0.0
ENV IMU_WS_PORT=3002

RUN npm install --no-save --no-audit --no-fund \
    ws@8.23.4 \
    pg@8.23.1 \
    dotenv@18.0.5 \
  && npm cache clean --force \
  && addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs imuuser

COPY --chown=imuuser:nodejs src/lib/imu/protocol-core.mjs ./src/lib/imu/protocol-core.mjs
COPY --chown=imuuser:nodejs src/lib/imu/ticket-core.mjs ./src/lib/imu/ticket-core.mjs
COPY --chown=imuuser:nodejs services/imu-acceptor ./services/imu-acceptor

USER imuuser

EXPOSE 3002

CMD ["node", "services/imu-acceptor/index.mjs"]

# ==============================================================================
# Stage 5: runner — minimal, non-root production web server (default target)
# ==============================================================================
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV MORE_DEMO_MODE=0
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# Run as an unprivileged user (security best practice for containers).
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs nextjs

# Copy only the minimal Next.js standalone trace, static assets, and public/MediaPipe files.
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
