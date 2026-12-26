#!/usr/bin/env bash
set -euo pipefail

# Daily PostgreSQL backup script for MoRe Ubuntu server.
# Keeps compressed SQL dumps in BACKUP_DIR (default: ~/more-backups) with 14-day retention.
# Never prints database credentials.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$HOME/more-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

if [[ -z "${COMPOSE_FILE:-}" ]]; then
  if [[ -f "$ROOT_DIR/compose.prod.yml" ]] && [[ ! -f "$ROOT_DIR/compose.yml" ]]; then
    COMPOSE_FILE="compose.prod.yml"
  elif [[ -f "$ROOT_DIR/compose.prod.yml" ]] && [[ -n "$(docker compose -f "$ROOT_DIR/compose.prod.yml" ps -q db 2>/dev/null || true)" ]]; then
    COMPOSE_FILE="compose.prod.yml"
  else
    COMPOSE_FILE="compose.yml"
  fi
fi

if [[ ! -f "$ROOT_DIR/.env" ]]; then
  echo "ERROR: Missing $ROOT_DIR/.env" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env"
set +a

PG_USER="${POSTGRES_USER:-more_dev}"
PG_DB="${POSTGRES_DB:-more}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="$BACKUP_DIR/more-${STAMP}.sql.gz"

cd "$ROOT_DIR"
docker compose -f "$COMPOSE_FILE" exec -T db pg_dump -U "$PG_USER" -d "$PG_DB" --no-owner --no-privileges | gzip -9 > "$OUT_FILE"
chmod 600 "$OUT_FILE"

find "$BACKUP_DIR" -name 'more-*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -delete

echo "Backup saved: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
