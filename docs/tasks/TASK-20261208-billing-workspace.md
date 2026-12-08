# 2026-12-08-r538 · Package billing workspace

The student page opens billing or a filtered renewal list. The package view keeps the contract, invoice, scheduling approval and hours independent. Finance uses its authorised correction review for package facts. The ledger lists linked corrections. The receipt workspace resolves missing or stale selections before showing creation. Existing write actions, accounting rules, approvals, scheduling, posting logic and schema are unchanged.

## Checks
- Production build and backend suite. Run tsx --test tests/*.test.ts and run the three database-dependent tests in isolated PostgreSQL databases for renewal order, cash exception, and reschedule notices.
- Run tuition posting, contract signing and entitlement correction UATs with disposable data. Verify an original 300-minute sale, a 90-minute deduction and the reversal of an extra 300 minutes produce a balance of 210 minutes.
- Test admin, finance, owner and teacher access. Exercise the four sections, classic view, receipt steps without proof, multiple invoices and proofs, stale IDs, filtered follow-up and a 390px viewport.
- Three baseline assertions used outdated reference text. Verify the locked intake row, homework audience picker and upload service, plus missing and reused screenshots with the current guide.
- Production verification is read-only. Check the deployed revision, PM2, HTTP and package facts. Do not submit financial actions for smoke testing.

## Recovery
Use the classic billing link for navigation issues. Revert this change through the normal release process to restore 0e3e92eb behaviour. No migration or balance adjustment is required.
