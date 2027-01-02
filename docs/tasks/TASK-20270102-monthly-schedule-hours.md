# 2027-01-02-r546 Monthly schedule hours

The monthly admin report now shows total hours in the existing sessions card, above the calendar, next to each nonempty day's count and in the PDF summary. Hours follow the existing month, teacher and campus filters. Each visible session contributes its scheduled end minus start once, including overlapping sessions and items after the sixth preview. Nonpositive durations contribute zero hours. Sum elapsed milliseconds before rounding to at most two decimals.

The read-only January 2027 baseline had 160 visible sessions and 13,410 scheduled minutes (223.5 hours). December 2026 had 142 sessions and 12,315 minutes (205.25 hours). No changes to attendance, scheduling, payments, payroll, package balances, CSV layout or schema. The existing query cap of 5,000 rows is unchanged.

Validation included the production build, backend suite, tests/monthly-schedule-hours.test.ts, a teacher and campus filtered render in each language with seven visible and one hidden session and an empty month, and PDF text verification. After release compare the report totals with direct time differences for both months and filtered subsets. Previous revision 948d23fd.
