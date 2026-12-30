#!/usr/bin/env bash
set -euo pipefail

mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="backups/cafeqr-${STAMP}.sql.gz"

docker compose -f docker-compose.vps.yml exec -T postgres \
  pg_dump -U cafeqr cafeqr | gzip > "${OUT_FILE}"

# Keep only the 14 most recent backups
ls -1t backups/cafeqr-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f

echo "Saved backup: ${OUT_FILE}"
