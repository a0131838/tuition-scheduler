# 2026-12-24-r542 — SGT upload snapshots

The server still runs the existing locked jobs at 02:30 (uploads) and 03:00 (database) in Asia/Singapore. Daily PostgreSQL dumps and their cloud verification remain in place. Keep seven local copies per old class. The encrypted restic repository is incremental and retains each day's directory tree. No cloud deletion is implemented. Keep all old objects until a separate decision after a successful recovery exercise.

## Prerequisites and activation

Use the ubuntu service account, umask 077 and the private directory /home/ubuntu/backups/sgt-vault. Use Ubuntu 24.04 packages restic 0.16.4 (bin/restic) and python3-boto3 with dependencies (helpers/libs/usr/lib/python3/dist-packages). Set PYTHONPATH for the vault tools only. Load the existing backup environment from /etc/tuition-scheduler/backup.env with export enabled. Never log secrets. The password file recovery.key is also held separately on the authorized workstation under ~/.sgt-backup/uploads-v2.key. Protect that copy independently. Do not put keys in COS, Git, tickets or chat.

Initialize separate restic v2 repositories repo (daily files) and legacy (old uncompressed tar streams) **only on first installation**. Run upload_vault.py with --vault, --source public/uploads, --state pointing to a private pilot directory and --drill. Check the recovered file count and cloud inventory. Seed the verified incremental.json from that pilot into the backup .health directory under the job lock, then create .health/vault-enabled and exercise the scheduled entry point. Removing the enable flag reverts to full uploads. Keep all keys, snapshots and originals during rollback. Program rollback point 42623b16.

## Verification and recovery

Uploads use a private same-region connection. Reject a conflicting existing object. Verify MD5 and size against COS for every encrypted repository object. Copy snapshots last. Require periodic cloud readback, restic check --read-data and restore --verify in a fresh isolated directory. On incremental failure, alert immediately and try a full backup. Inspect both results. The health record advances only after verified inventory. The capacity forecast uses the median of recent sampled changes. A migration can distort early estimates. Capacity-only repeat intervals at 70/80/90/95 percent are 7 days, 24 hours, 6 hours and 1 hour. Other warnings retain their faster cadence.

For disaster recovery, download the entire relevant prefix under the configured backup prefix, uploads-v2/repo/ or uploads-v2/legacy/, to a clean private directory. Recreate empty locks/ if absent. Set RESTIC_PASSWORD_FILE to the separate recovery key and RESTIC_REPOSITORY to that directory. Run restic check --read-data, restic snapshots and restic restore <snapshot> --verify --target <empty-private-directory>. Compare the upload tree and application references with a corresponding isolated database dump before any production restore. Keep mail, cron and external integrations disabled. Never restore directly over active data.

## Legacy conversion

Run import_upload_history.py from the private vault directory with the environment above. Only exact historical upload archive names are eligible. Verify source ETag, size and gzip CRC before importing. The snapshot contains uploads.tar, tagged with the source timestamp and compressed MD5, plus SHA-256 of the uncompressed stream. It is possible to recover the original tar contents without depending on the gzip header. Run upload_vault.py --vault <vault> --history --drill for the separate mirror and isolated checks. Compare SHA-256 of the recovered tar to its tag before extracting into a sandbox. Never silently substitute a broken snapshot.

preserve.json is a non-destructive review plan for the original gzip copies. Retain the latest 30 days, then weekly to 180 days, then monthly, plus protected upgrade copies. Review upgrades separately prior to any future cleanup. Database, GT website and shared documents are outside the plan. No archive cleanup is scheduled.
