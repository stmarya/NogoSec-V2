#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PROFILE="${1:-}"
ACTION="${2:-up}"
BASE_ENV="${BASE_ENV_FILE:-.env.production}"
COMPOSE_FILE="docker-compose.prod.yml"

if [[ -z "$PROFILE" ]]; then
  echo "Usage: ./ops/run-prod-profile.sh <profile> [action]"
  echo "Profiles: api-only | worker-cve-only | worker-ransom-only | worker-all"
  echo "Actions : up (default) | restart | down | ps | logs"
  exit 1
fi

PROFILE_ENV="ops/profiles/${PROFILE}.env"
if [[ ! -f "$PROFILE_ENV" ]]; then
  echo "Profile file not found: $PROFILE_ENV"
  exit 1
fi

if [[ ! -f "$BASE_ENV" ]]; then
  echo "Base env file not found: $BASE_ENV"
  echo "Set BASE_ENV_FILE=<file> or create .env.production"
  exit 1
fi

compose_cmd=(docker-compose --env-file "$BASE_ENV" --env-file "$PROFILE_ENV" -f "$COMPOSE_FILE")

case "$ACTION" in
  up)
    "${compose_cmd[@]}" up -d backend worker redis
    ;;
  restart)
    "${compose_cmd[@]}" up -d --force-recreate backend worker redis
    ;;
  down)
    "${compose_cmd[@]}" down
    ;;
  ps)
    "${compose_cmd[@]}" ps
    ;;
  logs)
    "${compose_cmd[@]}" logs --tail=100 -f
    ;;
  *)
    echo "Unsupported action: $ACTION"
    exit 1
    ;;
esac

echo "Applied profile '$PROFILE' with action '$ACTION'."
