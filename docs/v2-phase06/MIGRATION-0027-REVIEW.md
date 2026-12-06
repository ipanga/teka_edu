# Migration 0027: fresh-context review of the final SQL (9007097), 2026-12-07

Independent Claude session, fresh context, read-only (no database writes). Verdict: **no BLOCKER, no MAJOR**;
3 MINOR, 3 NIT. Not a human review; production application remains unauthorized.

Verified by running (read-only): `learningDayRefusal` for all 305 rows of `drc-calendar-2026-27.csv` against
`eligible_default` and `eligible_excluding_vacation`: 0 mismatches (213 learning days; 24 vacation weekdays eligible
under the owner's default policy). Journal/snapshot consistency; SQL sha256 equals the rehearsal receipt.
Verified by reading: trigger coverage (no UPDATE bypass; firing order), SECURITY DEFINER search_path and grants,
settings digest and academic-year binding, apply-time precondition and re-application refusal (receipts diffed),
family visibility unchanged except the removed month list (still only published `visible_edition`, pilot clock cap).
The "vacation refused" rehearsal rows come from a deliberately "exclude" rehearsal calendar, not the DRC v1 calendar.

| Finding | Action |
| --- | --- |
| MINOR-1 vacation dates cast only under "exclude" (doc overclaimed fail-closed) | Documentation corrected; SQL unchanged (only the migrator and the zod importer write calendars) |
| MINOR-2 rollback script atomicity depended on `psql -1` | Fixed: the script opens and commits its own transaction |
| MINOR-3 test gaps (`weekday_not_eligible`/`observed_holiday` first-reason branches, malformed vacation date, automated apply-refusal) | Open, recorded for the Phase 06 hardening list |
| NIT-1 nothing pins policy "recommend" for DRC calendars | Open: add to the calendar review checklist |
| NIT-2 IMMUTABLE vs STABLE casts | Open (only matters if indexed) |
| NIT-3 library keeps the latest 230 days | Open (pre-existing for canonical) |
