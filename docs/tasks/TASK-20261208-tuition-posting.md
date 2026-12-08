# Tuition posting and reconciliation

Direct individual minute packages with an automatic opening invoice, matching purchase batches and no executed agreement can complete their original contract even after attendance. A renewal must not consume that opening invoice. Manual credit requires an identified, matching purchase and invoice with an explanation. Unclear allocations require review. Shared, partner, monthly, count and special contract flows retain their distinct rules.

Migration 20261208051000_tuition_posting adds an allocation table with unique invoice and contract identities. Previously signed documents are not rewritten. Existing markers, previously credited purchases, order and activation evidence are checked at signature. The original package and contract locks protect concurrent changes. Manual top-ups for direct packages are blocked during pending signature or within ten minutes of a matching posting.

Package Balance Audit displays review signals on demand. They are not findings of debt and never trigger automated balance changes. Month-end and prepaid reports use effective purchase quantities only for audited, source-linked adjustments. Actual collection still requires independent receipt evidence. Unresolved adjustments stay reviewable. Corrections remain dated to their posting and do not silently revise earlier reporting cutoffs.

## Verification
Run npm run build and npm run test:backend. With a disposable migrated PostgreSQL at localhost:56406/postgres run tsx scripts/qa/tuition-posting-uat.ts. Exercise the existing signature and entitlement correction UATs plus renewal order and signature exception integration tests in their dedicated databases. Test browser preview, invalid minutes, the corrected balance, prepaid review and audit details. Reconcile the approved case after release without another write.

## Recovery
Keep the allocation table and original correction records. If rolling back to b3411140, suspend signing, top-ups and report exports until allocations made during this version have been reconciled. Old code ignores the allocation table and cannot protect against duplicate credits.
