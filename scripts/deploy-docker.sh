#!/usr/bin/env bash
set -euo pipefail

# Containerized production deploy script for MoRe (Docker Compose + GHCR).
# Safe to run manually on the Ubuntu server or from a GitHub Actions self-hosted runner.
# Never prints .env values, passwords, or national IDs.
#
# Usage:
#   bash scripts/deploy-docker.sh                # Pull & deploy IMAGE_TAG (default: latest) from GHCR
#   IMAGE_TAG=sha-abc1234 bash scripts/deploy-docker.sh   # Deploy/rollback a specific immutable image tag
#   bash scripts/deploy-docker.sh --local-build  # Build images locally (useful for laptop staging tests)

ROOT_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "$ROOT_DIR"

LOCAL_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --local-build) LOCAL_BUILD=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--local-build]" >&2
      exit 2
      ;;
  esac
done

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
export MORE_IMAGE="${MORE_IMAGE:-ghcr.io/krittheekachon/more}"
export IMAGE_TAG="${IMAGE_TAG:-latest}"

echo "==> [1/7] Checking server environment (${ROOT_DIR})"
if [[ ! -f "$ROOT_DIR/.env" ]]; then
  echo "ERROR: Missing $ROOT_DIR/.env. Copy .env.example to .env and configure server secrets first." >&2
  exit 1
fi
if [[ ! -f "$ROOT_DIR/$COMPOSE_FILE" ]]; then
  echo "ERROR: Missing $ROOT_DIR/$COMPOSE_FILE." >&2
  exit 1
fi

for cmd in docker curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '$cmd' is not installed or not in PATH." >&2
    exit 1
  fi
done

# Read only non-secret APP_PORT and IMU_WS_PORT if configured in .env.
APP_PORT="$(grep -E '^APP_PORT=' "$ROOT_DIR/.env" | tail -n 1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
APP_PORT="${APP_PORT:-3000}"
IMU_WS_PORT="$(grep -E '^IMU_WS_PORT=' "$ROOT_DIR/.env" | tail -n 1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
IMU_WS_PORT="${IMU_WS_PORT:-3002}"

if [[ "$LOCAL_BUILD" -eq 1 ]]; then
  echo "==> [2/7] Building Docker images locally (migrator + web + imu)"
  docker compose -f "$COMPOSE_FILE" --profile ops build migrate web imu
else
  echo "==> [2/7] Pulling images from registry (${MORE_IMAGE}:${IMAGE_TAG}, migrator-${IMAGE_TAG}, imu-${IMAGE_TAG})"
  docker compose -f "$COMPOSE_FILE" --profile ops pull migrate web imu
fi

echo "==> [3/7] Ensuring PostgreSQL container (db) is running and healthy"
docker compose -f "$COMPOSE_FILE" up -d db
for i in $(seq 1 30); do
  DB_CID="$(docker compose -f "$COMPOSE_FILE" ps -q db)"
  STATUS="$(docker inspect --format '{{.State.Health.Status}}' "$DB_CID" 2>/dev/null || echo starting)"
  if [[ "$STATUS" == "healthy" ]]; then
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "ERROR: PostgreSQL container did not become healthy in time (last status: $STATUS)." >&2
    exit 1
  fi
  sleep 2
done

echo "==> [4/7] Running pre-deploy PostgreSQL backup"
if [[ "${SKIP_PRE_DEPLOY_BACKUP:-0}" == "1" ]]; then
  echo "Skipping pre-deploy backup (SKIP_PRE_DEPLOY_BACKUP=1)."
elif [[ -f "$ROOT_DIR/scripts/backup-db.sh" ]]; then
  COMPOSE_FILE="$COMPOSE_FILE" bash "$ROOT_DIR/scripts/backup-db.sh"
else
  echo "WARNING: $ROOT_DIR/scripts/backup-db.sh not found; skipping pre-deploy backup." >&2
fi

echo "==> [5/7] Running one-shot database migration and catalog seed"
docker compose -f "$COMPOSE_FILE" --profile ops run --rm migrate

echo "==> [6/7] Starting/updating web and imu containers (${MORE_IMAGE}:${IMAGE_TAG})"
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans web imu

echo "==> [7/7] Verifying local HTTP readiness (web:${APP_PORT}, imu:${IMU_WS_PORT})"
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1:${APP_PORT}/" \
    && curl -fsS -o /dev/null "http://127.0.0.1:${IMU_WS_PORT}/health"; then
    echo "${IMAGE_TAG}" > "$ROOT_DIR/.last-deployed-tag"
    docker image prune -f >/dev/null 2>&1 || true
    echo "Deploy succeeded! web (:${APP_PORT}) and imu (:${IMU_WS_PORT}) are live (${MORE_IMAGE}:${IMAGE_TAG})"
    exit 0
  fi
  sleep 1
done

echo "ERROR: web or imu container did not become ready within 30s." >&2
docker compose -f "$COMPOSE_FILE" logs --tail=50 web imu || true
exit 1
