# 2026-12-28-r543 — Tutor renewal tracking

Finance → Tutor Recontracting opens /admin/hr/tutor-contracts/tracking for Sharilyn's designated finance account. HR managers can open it from the existing contracts page. Search by name or code and filter by the newest agreement per tutor. Earlier agreements remain expandable. Include returned agreements separately. Eligible tutors without records show as not created.

Access is scoped by immutable user ID, current FINANCE role and observer flag in lib/tutor-contracts/tracking.ts. Remove the grant when responsibilities change. Reviewers see rates, withdrawal reasons and archived completed PDFs, including personal information in those documents. No HR grant, writes, schema changes or contract updates.

Verification: npm run build and tsx --test tests/admin-navigation-regrouping.test.ts tests/tutor-contract-tracking.test.ts. Check T019 under withdrawn and confirm other finance accounts lack access. Roll back by reverting this release through the standard pipeline. Previous production e89417d0.
