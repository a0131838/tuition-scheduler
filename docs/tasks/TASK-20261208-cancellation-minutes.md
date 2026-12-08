# Cancellation minutes for assigned one-to-one lessons

Use the student calendar as a non-observer ADMIN. Verify prior credits and payroll adjustments first. Set final student and tutor minutes separately, record the reason, review the package delta and confirm once. Do not restore or gift minutes to correct the original charge. Finance checks cancellation history and teacher payroll detail before publication.

Migration 20261208010000_cancellation_minutes adds two nullable Attendance columns and a consistency check. No backfill. Original times and original cancellation reasons are retained. Review CANCELLATION_MINUTES_SET audit records for changes. The serializable write rechecks the preview, published payroll, package and lesson evidence. Salary treatment remains unchanged.

## Verification
- Run npm run build, npm run test:backend and targeted attendance, schedule, cancellation, ticket and payroll tests.
- With a disposable migrated PostgreSQL on localhost:56406 and local app on port 39536 using that same DB, run tsx tests/cancellation-minutes.integration.ts. Covers legacy charge, corrections, independent minutes, concurrency, lock, role, gift, cutoff and restoration.
- Chrome on isolated data: 90 to 60/60, original time unchanged, one 30 minute reversal, cancellation history and 1 hour of payable time. Also verify 30/45 during initial cancellation and refreshed balance.

## Recovery
Before first use, the previous app at 67bce8ac can run against the additive schema. Keep both columns. After any custom cancellation, pause edits and payroll publication and reconcile affected lessons, audit and package ledger before recovery. Prefer a forward fix, as the old payroll code ignores these minutes.
