#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

if [ -f ".venv/bin/python" ]; then
  PY="$ROOT_DIR/.venv/bin/python"
else
  PY="$(command -v python3)"
fi

if [ ! -d "$ROOT_DIR/data" ] && [ -z "${DATA_DIR:-}" ]; then
  echo "ERROR: Place the Destila data/ folder in $ROOT_DIR/data or set DATA_DIR."
  exit 1
fi

export DATA_DIR="${DATA_DIR:-$ROOT_DIR/data}"
export DATABASE_URL="${DATABASE_URL:-sqlite:///$ROOT_DIR/destila.db}"

if [ -d "$ROOT_DIR/frontend" ] && [ ! -d "$ROOT_DIR/frontend/dist" ]; then
  if command -v npm >/dev/null 2>&1; then
    echo "Building frontend bundle..."
    (cd "$ROOT_DIR/frontend" && npm install && npm run build)
  fi
fi

if [ -d "$ROOT_DIR/frontend/dist" ]; then
  export SERVE_STATIC_DIR="$ROOT_DIR/frontend/dist"
fi

echo "Ingesting CSV data into $DATABASE_URL..."
PYTHONPATH="$ROOT_DIR/backend" "$PY" -m app.db.ingest

echo "Starting Destila Plan Readiness server at http://127.0.0.1:8000"
PYTHONPATH="$ROOT_DIR/backend" "$PY" -m uvicorn app.main:app --host 0.0.0.0 --port 8000
