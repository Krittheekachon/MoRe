#!/usr/bin/env bash
set -euo pipefail

# Classify changed files for GitHub Actions CI/CD so docs/text-only edits skip
# heavy CI/Docker builds and single-service edits only rebuild the affected image.
#
# Usage:
#   # Read newline-separated repo-relative paths from stdin:
#   printf 'docs/checklist.md\n' | bash scripts/ci-detect-changes.sh
#
#   # Or inspect a git diff range directly:
#   bash scripts/ci-detect-changes.sh --diff <base> <head>
#   bash scripts/ci-detect-changes.sh --all   # force all targets true
#
# Output (key=value lines, compatible with $GITHUB_OUTPUT):
#   run_ci=true|false
#   web=true|false
#   migrator=true|false
#   imu=true|false
#   deploy_files=true|false
#   should_deploy=true|false

FORCE_ALL=0
DIFF_BASE=""
DIFF_HEAD=""
DIFF_DOTS=".."

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all)
      FORCE_ALL=1
      shift
      ;;
    --diff)
      DIFF_BASE="${2:-}"
      DIFF_HEAD="${3:-}"
      shift 3
      ;;
    --triple-dot)
      DIFF_DOTS="..."
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

emit() {
  local run_ci="$1" web="$2" migrator="$3" imu="$4" deploy_files="$5"
  local should_deploy="false"
  if [[ "$web" == "true" || "$migrator" == "true" || "$imu" == "true" || "$deploy_files" == "true" ]]; then
    should_deploy="true"
  fi
  echo "run_ci=${run_ci}"
  echo "web=${web}"
  echo "migrator=${migrator}"
  echo "imu=${imu}"
  echo "deploy_files=${deploy_files}"
  echo "should_deploy=${should_deploy}"
}

if [[ "$FORCE_ALL" -eq 1 ]]; then
  emit "true" "true" "true" "true" "true"
  exit 0
fi

CHANGED_FILES=""
if [[ -n "$DIFF_BASE" && -n "$DIFF_HEAD" ]]; then
  if [[ "$DIFF_BASE" == "0000000000000000000000000000000000000000" ]] \
    || ! git cat-file -e "${DIFF_BASE}^{commit}" 2>/dev/null \
    || ! git cat-file -e "${DIFF_HEAD}^{commit}" 2>/dev/null; then
    # First push, force-push, or missing base commit: safely run everything.
    emit "true" "true" "true" "true" "true"
    exit 0
  fi
  CHANGED_FILES="$(git diff --name-only "${DIFF_BASE}${DIFF_DOTS}${DIFF_HEAD}")"
else
  CHANGED_FILES="$(cat)"
fi

run_ci="false"
web="false"
migrator="false"
imu="false"
deploy_files="false"

while IFS= read -r path; do
  # Trim CR and skip blank lines
  path="${path%$'\r'}"
  [[ -z "$path" ]] && continue

  # 1. Docs / text / agent metadata never require CI, image rebuilds, or deploy
  case "$path" in
    public/*) ;;
    docs/*|*.md|*.txt|.agents/*|.claude/*|.codex/*|.windsurf/*|.gitignore|LICENSE|skills-lock.json)
      continue
      ;;
  esac

  # Any non-doc file runs CI
  run_ci="true"

  # 2. Web (Next.js standalone runner) image inputs
  case "$path" in
    Dockerfile|.dockerignore|package.json|package-lock.json|next.config.ts|tsconfig.json|postcss.config.mjs|next-env.d.ts|prisma/schema.prisma|prisma7.config.ts|scripts/setup-pose-assets.mjs|src/*|public/*)
      web="true"
      ;;
  esac

  # 3. Migrator image inputs
  case "$path" in
    Dockerfile|.dockerignore|prisma/*|prisma7.config.ts|scripts/create-doctor.mjs|scripts/create-imu-device.mjs|src/lib/imu/protocol-core.mjs|src/lib/imu/ticket-core.mjs)
      migrator="true"
      ;;
  esac

  # 4. IMU WebSocket Acceptor image inputs
  case "$path" in
    Dockerfile|.dockerignore|services/imu-acceptor/*|src/lib/imu/protocol-core.mjs|src/lib/imu/ticket-core.mjs)
      imu="true"
      ;;
  esac

  # 5. Server deployment files synced directly into /srv/more
  case "$path" in
    compose.prod.yml|scripts/deploy-docker.sh|scripts/backup-db.sh)
      deploy_files="true"
      ;;
  esac
done <<< "$CHANGED_FILES"

emit "$run_ci" "$web" "$migrator" "$imu" "$deploy_files"
