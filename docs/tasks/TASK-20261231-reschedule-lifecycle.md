# 2026-12-31-r545 — Closing invalid schedule notices

## Impact
All web/API deletions through deleteEmptySessionInTransaction now retire matching notices inside the same transaction. Unsent changes that restore the original times for the same household are invalidated. Previously sent or uncertain deletions are reviewed by staff. A prior completed confirmation remains intact with separate cancellation follow-up. No automatic sends. No schema or WeChat client changes.

The web console separates actionable notices, waiting, exceptions (including class time reached), waived, closed and invalidated history. The released miniapp uses its existing filters and refresh. For a cancellation before class starts use the web page for resolution. Web and staff API use the lesson time in the notice snapshot. No active notice can use the old send flow after deletion.

## Operation
In the server app directory run node --env-file=.env --import tsx scripts/reconcile-reschedule-notices.ts to preview. Verify scope before adding --apply. Expected initial cleanup based on the read-only check: 21 missing lessons, 20 invalidations, one manual review. Re-run to verify no repeat changes. Use bash ops/server/scripts/setup_reschedule_check.sh once for the daily 04:15 Asia/Singapore cron job. Check ~/logs/sgt-reschedule-check.log. The scan logs aggregate counts. Expired lessons remain for manual review. Each invalidation or review has a task audit. Never automatically contact families.

## Verification and rollback
npm run build, 899 tests passed and 3 skipped. The reschedule tests were also run on isolated PostgreSQL including two households, concurrent waiver, restoration with and without copying, deletion rollback, completed confirmation, expired lesson, repeated reconciliation. Local browser and staff API exercised the focused task, error display, retry, counts, filtered history and exceptions.

Previous production 8281520a. If rolling back, first disable only the crontab line tagged sgt-daily-reschedule-check. Reconcile any open NOTICE_REVIEW items before removing support. Preserve communications history and evidence. Do not restore raw sendability for deleted sessions.
