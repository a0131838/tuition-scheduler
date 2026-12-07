#!/usr/bin/env bash
set -euo pipefail

# Backup Postgres to a local dump file, then upload to object storage (S3-compatible).
#
# Secrets are read from /etc/tuition-scheduler/backup.env (not from ops/server/.deploy.env)
# so they won't be written into the app runtime .env.

ENV_FILE="${1:-ops/server/.deploy.env}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIND=database
source "$SCRIPT_DIR/backup_job.sh"

# Use the exact path returned by pg_dump's wrapper, never a directory timestamp.
LATEST="$(bash "$SCRIPT_DIR/backup_postgres.sh" "$ENV_FILE" --print-path)"
[[ -s "$LATEST" && "$LATEST" == "$BACKUP_DIR/"*.dump ]]
echo "Backup saved: $LATEST"
upload_and_verify "$LATEST"
