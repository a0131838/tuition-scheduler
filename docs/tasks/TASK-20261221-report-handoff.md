# 2026-12-21-r541 — Learning report handoff

After approval the final report desk showed a manual delivery form without explaining Emily’s task. Both desks now show the reviewer, time, and Emily’s latest recorded PDF export since approval. Separate delivery recording requires explicit confirmation. An expired reminder asks the reviewer to follow up directly.

The PC reminder PDF route checks staff access, an active versioned task, and the current report before and after rendering. General PDF and editing permissions are unchanged. Log midterm exports in staff workflows. Refresh the midterm row after decisions and reject stale approvals.

Verified via production build, 185 backend tests, 893 suite tests and three additional database cases. Local browser checks used isolated operations, CS, sales and observer accounts. Covered approval, revocation, reapproval, stale URLs, PDF download, manual confirmation, CS delivery, task removal and language variants. No external sends or real student changes.

No schema or historical data change. Roll back application code to 011f2b19 if necessary. A recorded export cannot establish actual parent receipt.
