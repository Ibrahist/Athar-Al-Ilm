#!/usr/bin/env bash
# Runs on the server inside the deploy checkout, after the caller has fast-forwarded it.
# Backs up Mongo + SQLite, rebuilds, restarts, restarts nginx, then health-checks.
# Holds a host-wide flock unless the caller already holds it (ATHAR_DEPLOY_LOCK_HELD=1).
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."

LOCK_FILE="${ATHAR_DEPLOY_LOCK:-/var/lock/athar-tadabbur-deploy.lock}"
if [[ "${ATHAR_DEPLOY_LOCK_HELD:-0}" != "1" ]]; then
  exec 9>"$LOCK_FILE"
  flock -w "${ATHAR_DEPLOY_LOCK_WAIT:-900}" 9 || { echo "another deploy holds $LOCK_FILE; aborting"; exit 4; }
fi

COMPOSE=(docker compose -f docker-compose.prod.yml)
PUBLIC_HOST=atharulilm.or.tz
STATE_DIR=.git/athar-deploy
BACKUP_ROOT="${ATHAR_BACKUP_ROOT:-/root/athar-backups}"
HEALTH_TRIES="${ATHAR_HEALTH_TRIES:-30}"
HEALTH_SLEEP="${ATHAR_HEALTH_SLEEP:-4}"
SQLITE_CAT='if [ -f /app/data/db.sqlite3 ]; then cat /app/data/db.sqlite3; fi'
mkdir -p "$STATE_DIR"

[[ -f .env ]] || { echo "MISSING .env in $(pwd)"; exit 2; }

NEW_SHA=$(git rev-parse --short=8 HEAD)
PREV_SHA=$(cat "$STATE_DIR/current-sha" 2>/dev/null || echo none)
echo "$PREV_SHA" > "$STATE_DIR/previous-sha"
echo "==> deploying $NEW_SHA (previous recorded: $PREV_SHA)"

BACKUP_DIR="$BACKUP_ROOT/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
"${COMPOSE[@]}" exec -T mongo sh -c 'mongodump --quiet --archive --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' </dev/null | gzip > "$BACKUP_DIR/mongo.archive.gz"
if [[ -n "$("${COMPOSE[@]}" ps --status running -q backend </dev/null)" ]]; then
  "${COMPOSE[@]}" exec -T backend sh -c "$SQLITE_CAT" </dev/null | gzip > "$BACKUP_DIR/sqlite.db.gz"
else
  "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh backend -c "$SQLITE_CAT" </dev/null | gzip > "$BACKUP_DIR/sqlite.db.gz"
fi
gzip -t "$BACKUP_DIR/mongo.archive.gz" "$BACKUP_DIR/sqlite.db.gz"
mongo_bytes=$(gzip -dc "$BACKUP_DIR/mongo.archive.gz" | wc -c)
[[ "$mongo_bytes" -gt 0 ]] || { echo "EMPTY mongo backup in $BACKUP_DIR, aborting before build"; exit 3; }
echo "==> backup ok: $BACKUP_DIR"

# Unique CACHEBUST per content dispatch or manual run. A push reuses the last value
# unless frontend/ or backend/ changed, so docs/script-only pushes keep the SSG layer.
TREE=$(git rev-parse HEAD:frontend HEAD:backend | sha256sum | cut -c1-16)
if [[ "${EVENT_NAME:-manual}" != "push" || ! -f "$STATE_DIR/cachebust" || "$TREE" != "$(cat "$STATE_DIR/frontend-tree" 2>/dev/null)" ]]; then
  date +%s > "$STATE_DIR/cachebust"
  echo "$TREE" > "$STATE_DIR/frontend-tree"
fi
export CACHEBUST=$(cat "$STATE_DIR/cachebust")
echo "==> CACHEBUST=$CACHEBUST (event ${EVENT_NAME:-manual})"

"${COMPOSE[@]}" build --pull </dev/null
"${COMPOSE[@]}" up -d --remove-orphans </dev/null
# nginx resolves upstream IPs once at start; restart so it sees the new backend IP.
"${COMPOSE[@]}" restart nginx </dev/null

probe() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$@" 2>/dev/null) || true
  echo "${code:-000}"
}

fe=000
api=000
healthy=0
for ((i = 1; i <= HEALTH_TRIES; i++)); do
  fe=$(probe http://127.0.0.1:8080/)
  api=$(probe -H "Host: $PUBLIC_HOST" -H 'X-Forwarded-Proto: https' http://127.0.0.1:8080/api/v1/curriculum/tracks/)
  if [[ "$fe" == "200" && "$api" == "200" ]]; then healthy=1; break; fi
  sleep "$HEALTH_SLEEP"
done
if [[ "$healthy" != "1" ]]; then
  "${COMPOSE[@]}" ps </dev/null || true
  echo "UNHEALTHY after deploy of $NEW_SHA (frontend=$fe api=$api)."
  echo "Previous recorded SHA: $PREV_SHA. Backup: $BACKUP_DIR"
  echo "Manual rollback: see plans/001-reliable-deploy-backup-rollback.md 'Rollback procedure'."
  exit 1
fi

echo "$NEW_SHA" > "$STATE_DIR/current-sha"
docker image prune -f
echo "Deployed $NEW_SHA; backup at $BACKUP_DIR"
