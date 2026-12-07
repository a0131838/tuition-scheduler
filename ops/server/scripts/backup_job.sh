#!/usr/bin/env bash
# Sourced by both backup entry points. Keep the shared lock until the
# inventory is verified and its health state has been published.
STAGE=create
report_failure() {
  local rc=$?
  if (( rc != 0 )); then
    echo "Backup failed: $KIND stage=$STAGE" >&2
    bash "$SCRIPT_DIR/check-disk-usage.sh" "$ENV_FILE" --backup-failed "$KIND" --failure-stage "$STAGE" || true
  fi
}
trap report_failure EXIT
case "${2:-}" in
  "") ROTATE=true ;;
  --no-prune) ROTATE=false ;;
  *) echo "Unexpected backup option" >&2; exit 2 ;;
esac
set -a
source "$ENV_FILE"
set +a
# Serialize creation/rotation so concurrent runs cannot replace verification state.
BACKUP_DIR="${BACKUP_DIR:-/home/ubuntu/backups/${APP_NAME:-tuition-scheduler}}"
mkdir -p "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/.backup.lock"
flock -w 300 9


upload_and_verify() {
  local archive="$1"
  STAGE=upload
  set -a
  source /etc/tuition-scheduler/backup.env
  set +a
  bash "$SCRIPT_DIR/upload_object_storage_s3.sh" "$archive"
  STAGE=verify
  python3 "$SCRIPT_DIR/verified_backup_retention.py" --check-file "$archive"
  STAGE=history
  local args=(--directory "$BACKUP_DIR")
  if [[ "$ROTATE" == true ]]; then args+=(--apply); fi
  python3 "$SCRIPT_DIR/verified_backup_retention.py" "${args[@]}"
}
