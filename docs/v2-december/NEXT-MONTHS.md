# Next monthly packages — work orders (not authorized for bulk authoring)

Prepared 2026-12-06. Owner sequence: **December (in progress) → October → November → January 2027 → onward**.
Only December is authorized. These orders are paperwork: no lesson, picture or recording is produced from them until
the owner authorizes that month.

## Rules every month keeps

- Calendar: `content/v2/foundations/drc-calendar-2026-27.csv`, `eligible_default` (vacation weekdays in, statutory
  holidays and weekends out). Verify the counts again before authoring.
- Objectives: `content/v2/foundations/cycle1-objectives.json` month roles (introduce/practice/consolidate/revise);
  only non-X objectives become on-screen activities; P objectives by guided practice, O by scored kinds.
- No duplicate lesson: a new month never reuses a lesson title or the same scored item set; reused pictures are fine.
- Late enrolment: current period only, no forced backlog; all earlier published lessons stay in the library for
  optional revision (records nothing).
- Same pipeline as December: `COVERAGE.tsv` matrix → validator (`scripts/v2/<month>.ts`, generalize
  `scripts/v2/december.ts`) → authoring guide → `fill-media.py` → art requests reviewed before generation → Piper
  batch → local publish + browser probe → human gates.

## Work order O — October 2026 (22 dates)

- Dates: 1, 2, 5–9, 12–16, 19–23, 26–30 October.
- Objectives scheduled (non-X): PS 11, MS 13, GS 13 — mostly *practice* of September introductions, plus first
  introductions (PS 4, MS 6, GS 6).
- Value: optional revision for children already on V2 (October is past). Medium review load.
- Prerequisite tooling: generalize the December validator/fill tool by month (½ day).

## Work order N — November 2026 (21 dates)

- Dates: 2–6, 9–13, 16–20, 23–27, 30 November.
- Objectives (non-X): PS 19, MS 20, GS 21 — consolidation of September, practice of October, new introductions.
- Ensure December's "revise" items are not taught for the first time in November out of order.

## Work order J — January 2027 (19 dates)

- Dates: 5–8, 11–15, 18–22, 25–29 January (1 and 4 January statutory holidays).
- Objectives (non-X): PS 19, MS 22, GS 22 — consolidation of December, revision of autumn.
- This is the next **current-period** month: it should be ready (human gates passed) before 5 January 2027 if the
  pilot is live. Lead time: authoring ≈1 day, media ≈1 day, then human review time.

## Each work order delivers before generation

1. Verified dates and the COVERAGE matrix (titles, objectives, mechanics) — validator OK.
2. Illustration requests (reuse first; new art briefs) and audio transcript list for review.
3. Review plan (educator, listener, child-test volunteers) and the rights note for any new source.
