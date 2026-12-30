# 2026-12-30-r544 — Delegated SOP approvals

## Decision and scope
Designated Jasmine admin manager may publish, return, archive and review uploaded operational SOPs and teacher materials, including her own. Other managers and same-name logins receive no default approval. Built-in guides and delegation remain system-owner only. No production submission has been processed. No migrations.

## Administration
Training Centre → SOP inventory & feedback → SOP approver access grants/revokes for ADMIN managers. The default grant is keyed to the verified admin ID in lib/sop-approval.ts. An explicit REVOKE takes precedence. Use the system owner's Final approval for this topic action on a material to reserve the topic, including future versions using its identifier in this library. Titles do not imply a reservation. Prior to authorising sensitive policies, verify the responsible approver. Settings and decisions are audited. Review counts are in-app at /training, /training/sop-review and /admin/approvals.

## Checks
npm run build, tsc --noEmit, tsx --test tests/*.test.ts (899 passed, 3 skipped). Local PostgreSQL and Playwright using synthetic accounts and files exercised submission, staff denial, return and resubmission, approval, topic lock, grant/revoke, replacement, archive, teacher scope and monthly review. Checked all nine guide pages. Production read-only check of four remote file headers and submission history. Verify production permissions with no staff session or document mutations.

## Risk and rollback
Previous production 2dd9854a. Revert through the guarded release path. Existing publications remain effective and AppSetting policy entries are retained. Delegated self-approval is intentional. Monthly review is separate from first publication. Use Training Centre for both managed categories instead of generic shared documents.
