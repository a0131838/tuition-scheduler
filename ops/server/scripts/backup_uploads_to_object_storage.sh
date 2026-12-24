#!/usr/bin/env bash
set -euo pipefail

# Use the encrypted repository after commissioning. Keep the legacy full backup for rollback.

ENV_FILE="${1:-ops/server/.deploy.env}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIND=uploads
source "$SCRIPT_DIR/backup_job.sh"

APP_DIR="${APP_DIR:-/home/ubuntu/apps/tuition-scheduler}"
UPLOADS_DIR="${UPLOADS_DIR:-$APP_DIR/public/uploads}"
[[ -d "$UPLOADS_DIR" ]] || { echo "Uploads directory not found" >&2; exit 1; }
STATE_DIR="${BACKUP_STATE_DIR:-$BACKUP_DIR/.health}"
if [[ -f "$STATE_DIR/vault-enabled" ]]; then
  STAGE=vault
  set -a
  source /etc/tuition-scheduler/backup.env
  set +a
  VAULT="${SGT_VAULT:-/home/ubuntu/backups/sgt-vault}"
  umask 077
  if PYTHONPATH="$VAULT/helpers/libs/usr/lib/python3/dist-packages" nice -n 12 python3 "$SCRIPT_DIR/upload_vault.py" \
      --vault "$VAULT" --source "$UPLOADS_DIR" --state "$STATE_DIR"; then
    STAGE=history
    python3 "$SCRIPT_DIR/verified_backup_retention.py" --directory "$BACKUP_DIR"
    exit 0
  fi
  # Preserve this day's coverage even if the incremental repository is unavailable.
  echo "Incremental backup failed. Falling back to legacy full backup." >&2
  bash "$SCRIPT_DIR/check-disk-usage.sh" "$ENV_FILE" --backup-failed uploads --failure-stage vault || true
  STAGE=create
fi
STAMP="$(date +%Y%m%d_%H%M%S)"
APP_NAME="${APP_NAME:-tuition-scheduler}"
ARCHIVE_PATH="$BACKUP_DIR/${APP_NAME}_uploads_${STAMP}.tar.gz"

tar -C "$(dirname "$UPLOADS_DIR")" -czf "$ARCHIVE_PATH.partial" "$(basename "$UPLOADS_DIR")"
gzip -t "$ARCHIVE_PATH.partial"
mv "$ARCHIVE_PATH.partial" "$ARCHIVE_PATH"
echo "Created: $ARCHIVE_PATH"
upload_and_verify "$ARCHIVE_PATH"
