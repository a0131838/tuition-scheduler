#!/usr/bin/env bash
set -euo pipefail

# Create a compressed archive of public/uploads, then upload it to S3-compatible object storage.

ENV_FILE="${1:-ops/server/.deploy.env}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIND=uploads
source "$SCRIPT_DIR/backup_job.sh"

APP_DIR="${APP_DIR:-/home/ubuntu/apps/tuition-scheduler}"
UPLOADS_DIR="${UPLOADS_DIR:-$APP_DIR/public/uploads}"
[[ -d "$UPLOADS_DIR" ]] || { echo "Uploads directory not found" >&2; exit 1; }
STAMP="$(date +%Y%m%d_%H%M%S)"
APP_NAME="${APP_NAME:-tuition-scheduler}"
ARCHIVE_PATH="$BACKUP_DIR/${APP_NAME}_uploads_${STAMP}.tar.gz"

tar -C "$(dirname "$UPLOADS_DIR")" -czf "$ARCHIVE_PATH.partial" "$(basename "$UPLOADS_DIR")"
gzip -t "$ARCHIVE_PATH.partial"
mv "$ARCHIVE_PATH.partial" "$ARCHIVE_PATH"
echo "Created: $ARCHIVE_PATH"
upload_and_verify "$ARCHIVE_PATH"
