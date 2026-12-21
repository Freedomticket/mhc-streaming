#!/bin/bash
# Makes a copy of the database on YOUR computer. Nothing is uploaded anywhere, and nothing runs by itself.
# Usage:   DATABASE_URL='<Render External Database URL>' bash scripts/backup-database.sh
# The URL is a password: type it only into your own terminal, never into chat or into a file in this repo.
set -euo pipefail
if [ -z "${DATABASE_URL:-}" ]; then echo "Set DATABASE_URL first (see EXIT_PLAN.md)."; exit 1; fi
command -v pg_dump >/dev/null || { echo "pg_dump is not installed. Install the PostgreSQL client tools first."; exit 1; }
OUT="${BACKUP_DIR:-$HOME/mhc-backups}"
mkdir -p "$OUT"
FILE="$OUT/mhc-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --no-privileges --file "$FILE" "$DATABASE_URL"
chmod 600 "$FILE"
echo "Saved: $FILE ($(du -h "$FILE" | cut -f1)). Keep a second copy on a drive that is not this computer."
