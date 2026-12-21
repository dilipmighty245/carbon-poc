#!/usr/bin/env bash
# Local development stack with persistent data and no Kubernetes:
#   - graph (orgs, users, facilities): file-backed via LOCAL_DATA_DIR
#   - telemetry readings: TimescaleDB container with a named Docker volume
#   - API (go run ./cmd/api) and the Vite UI
#
# Usage: scripts/dev_local.sh start|stop|status|reset
#   start   start everything; safe to run repeatedly
#   stop    stop API, UI and the database container (data is kept)
#   status  show what is running
#   reset   stop and DELETE the graph file, telemetry volume and key (asks first)
#
# Overridable: API_PORT (18080), UI_PORT (5173), DB_PORT (55432), DATA_DIR
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/.dev-data/local}"   # .dev-data/ is git-ignored
API_PORT="${API_PORT:-18080}"
UI_PORT="${UI_PORT:-5173}"
DB_PORT="${DB_PORT:-55432}"
DB_CONTAINER="carbon-telemetry-dev"
DB_VOLUME="carbon-telemetry-data"
DB_IMAGE="${DB_IMAGE:-timescale/timescaledb:latest-pg16}"
KEY_FILE="$DATA_DIR/.telemetry-key"
DB_PASSWORD_FILE="$DATA_DIR/.db-password"

container_state() { # running|exited|...|missing
  local s
  s="$(docker ps -a --filter "name=^$1\$" --format '{{.State}}' | head -1)"
  echo "${s:-missing}"
}

log() { printf '==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

port_pid() { lsof -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1 || true; }

wait_for() { # url, label, seconds
  local i
  for ((i = 0; i < $3; i++)); do curl -sf "$1" >/dev/null 2>&1 && return 0; sleep 1; done
  die "$2 did not become ready ($1). See $DATA_DIR/$2.log"
}

stop_port() { # port, label: stop the listener and its `go run`/`npm` parent
  local pid parent
  pid="$(port_pid "$1")"
  [ -n "$pid" ] || return 0
  parent="$(ps -o ppid= -p "$pid" | tr -d ' ')"
  log "Stopping $2 (pid $pid)"
  kill "$pid" 2>/dev/null || true
  case "$(ps -o comm= -p "$parent" 2>/dev/null)" in *go|*npm|*node) kill "$parent" 2>/dev/null || true ;; esac
}

ensure_secrets() {
  mkdir -p "$DATA_DIR"
  # Reusing the key keeps saved gateway passwords decryptable after a restart.
  [ -f "$KEY_FILE" ] || { openssl rand -base64 32 >"$KEY_FILE"; chmod 600 "$KEY_FILE"; }
  [ -f "$DB_PASSWORD_FILE" ] || { openssl rand -hex 16 >"$DB_PASSWORD_FILE"; chmod 600 "$DB_PASSWORD_FILE"; }
}

start_db() {
  local state password
  password="$(cat "$DB_PASSWORD_FILE")"
  state="$(container_state "$DB_CONTAINER")"
  case "$state" in
    running) log "TimescaleDB already running" ;;
    missing)
      log "Creating TimescaleDB container with volume $DB_VOLUME"
      docker run -d --name "$DB_CONTAINER" \
        -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=telemetry \
        -v "$DB_VOLUME":/var/lib/postgresql/data \
        -p "127.0.0.1:$DB_PORT:5432" "$DB_IMAGE" >/dev/null ;;
    *) log "Starting existing TimescaleDB container"; docker start "$DB_CONTAINER" >/dev/null ;;
  esac
  local i
  for ((i = 0; i < 60; i++)); do
    docker exec "$DB_CONTAINER" pg_isready -U postgres -d telemetry >/dev/null 2>&1 && return 0
    sleep 1
  done
  die "TimescaleDB did not become ready"
}

start_api() {
  if [ -n "$(port_pid "$API_PORT")" ]; then log "API already listening on :$API_PORT"; return; fi
  log "Starting API on :$API_PORT (graph: $DATA_DIR/graph.json)"
  (
    cd "$ROOT"
    export PORT="$API_PORT" KUBECONFIG='' LOCAL_DATA_DIR="$DATA_DIR"
    export TELEMETRY_DATABASE_URL="postgres://postgres:$(cat "$DB_PASSWORD_FILE")@127.0.0.1:$DB_PORT/telemetry?sslmode=disable"
    export TELEMETRY_ENCRYPTION_KEY="$(cat "$KEY_FILE")"
    nohup go run ./cmd/api >"$DATA_DIR/api.log" 2>&1 &
  )
  wait_for "http://localhost:$API_PORT/healthz" api 120
}

start_ui() {
  if [ -n "$(port_pid "$UI_PORT")" ]; then log "UI already listening on :$UI_PORT"; return; fi
  [ -d "$ROOT/digital-passport-app/node_modules" ] || die "run: cd digital-passport-app && npm install"
  log "Starting UI on :$UI_PORT"
  (
    cd "$ROOT/digital-passport-app"
    export VITE_API_PROXY_TARGET="http://localhost:$API_PORT" VITE_API_BASE_URL=/api/v1
    nohup npm run dev -- --port "$UI_PORT" --strictPort >"$DATA_DIR/ui.log" 2>&1 &
  )
  wait_for "http://localhost:$UI_PORT" ui 60
}

cmd_start() {
  command -v docker >/dev/null || die "docker is required"
  docker info >/dev/null 2>&1 || die "docker is not running"
  ensure_secrets
  start_db
  start_api
  start_ui
  cat <<EOF

UI:        http://localhost:$UI_PORT
API:       http://localhost:$API_PORT/api/v1
Graph:     $DATA_DIR/graph.json   (persists across restarts)
Readings:  Docker volume $DB_VOLUME
Logs:      $DATA_DIR/api.log, $DATA_DIR/ui.log
EOF
}

cmd_stop() {
  stop_port "$UI_PORT" UI
  stop_port "$API_PORT" API
  docker stop "$DB_CONTAINER" >/dev/null 2>&1 && log "Stopped TimescaleDB (volume kept)" || true
}

cmd_status() {
  printf 'API  :%s  %s\n' "$API_PORT" "$([ -n "$(port_pid "$API_PORT")" ] && echo running || echo stopped)"
  printf 'UI   :%s  %s\n' "$UI_PORT" "$([ -n "$(port_pid "$UI_PORT")" ] && echo running || echo stopped)"
  printf 'DB   %s  %s\n' "$DB_CONTAINER" "$(container_state "$DB_CONTAINER")"
  [ -f "$DATA_DIR/graph.json" ] && printf 'Graph %s (%s bytes)\n' "$DATA_DIR/graph.json" "$(wc -c <"$DATA_DIR/graph.json" | tr -d ' ')"
}

cmd_reset() {
  printf 'This deletes %s, volume %s and the saved keys. Type "reset" to confirm: ' "$DATA_DIR" "$DB_VOLUME"
  read -r answer
  [ "$answer" = reset ] || die "aborted"
  cmd_stop
  docker rm -f "$DB_CONTAINER" >/dev/null 2>&1 || true
  docker volume rm "$DB_VOLUME" >/dev/null 2>&1 || true
  rm -rf "$DATA_DIR"
  log "Reset complete"
}

case "${1:-}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  status) cmd_status ;;
  reset) cmd_reset ;;
  *) sed -n '2,13p' "${BASH_SOURCE[0]}"; exit 2 ;;
esac
