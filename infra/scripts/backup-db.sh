#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
PG_USER="${POSTGRES_USER:-sikka}"
PG_DB="${POSTGRES_DB:-sikka_dev}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/sikka_${PG_DB}_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

echo "[backup-db] Dumping PostgreSQL database '${PG_DB}' -> ${OUT_FILE}"

if docker compose ps --status running postgres 2>/dev/null | grep -q postgres; then
  docker compose exec -T postgres pg_dump -U "${PG_USER}" --no-owner --no-privileges "${PG_DB}" | gzip -9 > "${OUT_FILE}"
elif command -v pg_dump >/dev/null 2>&1 && [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump "${DATABASE_URL}" --no-owner --no-privileges | gzip -9 > "${OUT_FILE}"
else
  echo "[backup-db] ERROR: Neither running 'postgres' Compose container nor local pg_dump+DATABASE_URL found." >&2
  exit 1
fi

find "${BACKUP_DIR}" -name "sikka_${PG_DB}_*.sql.gz" -type f -mtime +"${RETENTION_DAYS}" -delete || true
echo "[backup-db] Backup completed ($(du -h "${OUT_FILE}" | cut -f1))."
