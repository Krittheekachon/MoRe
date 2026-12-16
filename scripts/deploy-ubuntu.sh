#!/usr/bin/env bash
set -euo pipefail

# Production deploy script for MoRe on an Ubuntu server.
# Safe to run manually on the server or from a GitHub Actions self-hosted runner.
# Never prints .env values, passwords, or national IDs.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PULL_MAIN=0
REFRESH_ASSETS=0
BRANCH="${DEPLOY_BRANCH:-main}"

for arg in "$@"; do
  case "$arg" in
    --pull) PULL_MAIN=1 ;;
    --refresh-assets) REFRESH_ASSETS=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--pull] [--refresh-assets]" >&2
      exit 2
      ;;
  esac
done

echo "==> [1/8] Checking server environment"
if [[ ! -f "$ROOT_DIR/.env" ]]; then
  echo "ERROR: Missing $ROOT_DIR/.env. Copy .env.example to .env and configure server secrets first." >&2
  exit 1
fi

for cmd in git node npm npx docker pm2 curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '$cmd' is not installed or not in PATH." >&2
    exit 1
  fi
done

if [[ "$PULL_MAIN" -eq 1 ]]; then
  echo "==> [2/8] Updating source code from origin/$BRANCH"
  git fetch origin "$BRANCH"
  git checkout "$BRANCH"
  git reset --hard "origin/$BRANCH"
else
  echo "==> [2/8] Using current local checkout ($(git rev-parse --short HEAD))"
fi

echo "==> [3/8] Ensuring PostgreSQL container (db) is running and healthy"
docker compose up -d db
for i in $(seq 1 30); do
  STATUS="$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q db)" 2>/dev/null || echo starting)"
  if [[ "$STATUS" == "healthy" ]]; then
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "ERROR: PostgreSQL container did not become healthy in time (last status: $STATUS)." >&2
    exit 1
  fi
  sleep 2
done

echo "==> [4/8] Installing dependencies (npm ci)"
npm ci

echo "==> [5/8] Generating Prisma client, applying migrations, and syncing catalog"
npx --no-install prisma generate --config prisma7.config.ts
npx --no-install prisma migrate deploy --config prisma7.config.ts
node prisma/seed.mjs

echo "==> [6/8] Ensuring MediaPipe pose assets are provisioned"
if [[ "$REFRESH_ASSETS" -eq 1 ]] || \
   [[ ! -f "$ROOT_DIR/public/mediapipe/pose_landmarker_full.task" ]] || \
   [[ ! -f "$ROOT_DIR/public/mediapipe/pose_landmarker_heavy.task" ]] || \
   [[ ! -d "$ROOT_DIR/public/mediapipe/wasm" ]]; then
  node scripts/setup-pose-assets.mjs
else
  echo "    MediaPipe assets already present (pass --refresh-assets to re-download)."
fi

echo "==> [7/8] Building production Next.js bundle"
MORE_DEMO_MODE=0 npm run build

echo "==> [8/8] Starting or reloading PM2 process"
pm2 startOrReload "$ROOT_DIR/ecosystem.config.cjs" --env production --update-env
pm2 save

echo "==> Verifying local HTTP readiness on 127.0.0.1:3000"
for i in $(seq 1 20); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/; then
    echo "Deploy succeeded! Commit $(git rev-parse --short HEAD) is live on http://127.0.0.1:3000"
    exit 0
  fi
  sleep 1
done

echo "ERROR: Next.js did not respond with HTTP 200 on http://127.0.0.1:3000 within 20s." >&2
pm2 logs more --lines 40 --nostream || true
exit 1
