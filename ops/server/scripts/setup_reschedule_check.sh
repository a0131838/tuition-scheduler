#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"
MARKER='# sgt-daily-reschedule-check'
mkdir -p "$HOME/logs"
current="$(crontab -l)"
entry="15 4 * * * cd '$APP_DIR' && /usr/bin/node --env-file=.env --import tsx scripts/reconcile-reschedule-notices.ts --apply >> '$HOME/logs/sgt-reschedule-check.log' 2>&1 $MARKER"
{ printf '%s\n' "$current" | awk -v marker="$MARKER" 'index($0,marker)==0'; echo "$entry"; } | crontab -
