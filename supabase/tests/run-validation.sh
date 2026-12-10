#!/usr/bin/env bash
# =============================================================================
# run-validation.sh
# Validates Supabase migrations 001..004, seed.sql (idempotency), RLS policies,
# and RPC geofencing smoke tests.
# Uses a temporary postgres:16 Docker container when the Docker daemon is active,
# or falls back to PGlite (PostgreSQL 16 WASM + pgcrypto) when Docker is offline.
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  CONTAINER_NAME="hris-pg-validate-$$"
  PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"

  cleanup() {
    docker rm -f "${CONTAINER_NAME}" >/dev/null 2>&1 || true
  }
  trap cleanup EXIT

  echo "[db:validate] Docker daemon detected — starting ${PG_IMAGE} (${CONTAINER_NAME})..."
  docker run -d \
    --name "${CONTAINER_NAME}" \
    -e POSTGRES_PASSWORD=postgres \
    -e POSTGRES_DB=postgres \
    "${PG_IMAGE}" >/dev/null

  echo "[db:validate] Waiting for PostgreSQL to accept connections..."
  for i in {1..30}; do
    if docker exec "${CONTAINER_NAME}" pg_isready -U postgres >/dev/null 2>&1; then
      break
    fi
    if [[ "${i}" -eq 30 ]]; then
      echo "[db:validate] PostgreSQL failed to start in time" >&2
      exit 1
    fi
    sleep 1
  done

  run_sql() {
    local file="$1"
    echo "[db:validate] Applying ${file#${ROOT_DIR}/}..."
    docker exec -i "${CONTAINER_NAME}" \
      psql -U postgres -d postgres -v ON_ERROR_STOP=1 --quiet < "${file}"
  }

  run_sql "${ROOT_DIR}/supabase/tests/00_supabase_stubs.sql"
  run_sql "${ROOT_DIR}/supabase/migrations/001_initial_schema.sql"
  run_sql "${ROOT_DIR}/supabase/migrations/002_rpc_geofencing.sql"
  run_sql "${ROOT_DIR}/supabase/migrations/003_rls_and_storage.sql"
  run_sql "${ROOT_DIR}/supabase/migrations/004_cron_jobs.sql"
  run_sql "${ROOT_DIR}/supabase/seed.sql"

  echo "[db:validate] Re-running seed.sql to verify idempotency..."
  run_sql "${ROOT_DIR}/supabase/seed.sql"

  run_sql "${ROOT_DIR}/supabase/tests/99_smoke_tests.sql"

  echo "[db:validate] SUCCESS — All migrations, seeds, RLS policies, RPCs, and smoke tests passed."
else
  echo "[db:validate] Docker daemon unavailable — running against PGlite (PostgreSQL 16 WASM)..."
  node "${ROOT_DIR}/supabase/tests/validate-pglite.mjs"
fi
