# 2026-12-08-r539 — Student quick scheduling

The old Schedule button remained disabled until a separate teacher-specific preview. Replace that pair in the student workspace with Check & schedule, a per-date availability review and a confirmation for the selected teacher. Explain reject and skip results, invalidate stale reviews, and show the actual outcome after partial success.

Preview uses the same lookup without group, class or enrolment creation. The optional reviewedWeeks list restricts skip-mode writes to the confirmed dates. Preserve live transaction checks, all-or-nothing reject, cancellation recovery, ticket restrictions and existing classic and transfer controls.

Verify with npm run build, npm run test:backend, tests/*.test.ts and isolated PostgreSQL integration cases. Browser scenarios use synthetic data only: single lesson, four Tuesdays across December and January, switch teachers, edit weeks, reject vs skip, double click, replay and full conflict. Compare group/class/enrolment/session counts before preview and after submission.

Availability can change before confirmation. Review does not reserve a slot. No schema change or historical cleanup. Roll back the application to 3b2a776a if necessary, preserving legitimately scheduled lessons.
