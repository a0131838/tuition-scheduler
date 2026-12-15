# 2026-12-15-r540 — New Oriental student search

Use the existing New Oriental student source. On the Students page only, show lesson mode in the source cell for those students and reveal the mode filter when that source is selected. Use a native GET for this form to prevent a concurrent router refresh from showing the old query. Preserve the applied filters on pagination and when returning from a student.

Derive the mode from the same eligible upcoming lessons used by the student schedule summary. A mix of online and in-person campuses matches both filters but counts once in All. Without upcoming lessons, use the most recent completed lesson with PRESENT or LATE attendance. Mark attendance older than 90 days as historical. Leave the mode unconfirmed in the absence of evidence. Expose the basis on demand. Apply search, source, type, view and schedule scope before counting and pagination.

No schema, student, package, attendance, scheduling or finance changes. Keep the private review workbook outside this repository and the deployment. No settlement inference from lesson mode.

Verify with the production build, backend tests, full test suite, isolated PostgreSQL cases and a synthetic browser run covering scope changes, mixed, cancelled or absent lessons, historical attendance, pagination, search, missing source, clear and remembered filters. Check production counts read-only after release. Roll back application code to 5bed6b31 if needed.
