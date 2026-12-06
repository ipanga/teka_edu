# Proposal: November 2026 V2 package (for owner authorization), 2026-12-07

Not authorized yet. Nothing below has been produced. Owner sequence: December (done, drafts) → October (done,
drafts) → **November** → January 2027.

## Scope

- 21 eligible dates (calendar-drc-2026-2027 v1, verified with the 0027 rule `learningDayRefusal`): 2–6, 9–13, 16–20,
  23–27, 30 November → **63 assignments** (PS, MS, GS).
- Objectives (non-X): PS 19, MS 20, GS 21 — consolidation of September, practice of October, introductions that
  December revises. Rule: nothing December "revises" may first appear out of order; November must bridge October →
  December (map built from both packages' COVERAGE.tsv, which now exist).
- Lesson ids LSN2-<G>-11NN; audio MED2-NOV-V-…; new art MED2-NOV-ART-…; validator `scripts/v2/month.ts november`
  (the month-parameterized validator from October; add the November config only).

## Method (what changed after December and October)

1. COVERAGE.tsv + curriculum map first, checked against October and December coverage (no duplicate scored item set).
2. Authoring with the defect checklist both AI reviews produced (`docs/v2-december/AI-REVIEW-FINDINGS.md`,
   `AI-REVIEW-2.md`, `docs/v2-october/AI-REVIEW-FINDINGS.md`): no answer that is the only one differing by colour,
   size, layout (compact vs spread) or drawing style; no answer word in the intro of the same activity; help that counts
   on rather than to the total; no spoken « plus » ambiguity; parent summaries rewritten whenever an activity changes;
   labels sized for 128 px cards (now enforced by the D5 component fix, not by shortening words).
3. Two fresh-context AI review rounds before any media generation (December needed two; October one plus fixes).
4. Media: reuse first (September + October + December libraries ≈ 480 pictures); deterministic cards locally; only
   genuinely new scenes to Codex (owner's ChatGPT subscription, no API); Piper for speech; phonemes and real sounds
   per `AUDIO-SOUND-CATEGORIES.md` (human recordings / owner-approved sources), never synthesized words.
5. Publish + browser probe on an isolated 0027 database (no constraint override), Chromium all days + WebKit sample,
   desktop and 390 px.
6. Review page: add `--month november=…`; November would be priority 3 like October (past month, optional
   revision) unless the owner wants it earlier.

## Estimate

About 63 lessons (~190 activities), ~900 Piper clips, ~60–120 new pictures (mostly local), ~15–25 Codex scenes.
Human review load comparable to October; it can run in parallel with December/October review.

## Decisions requested

- Authorize November local production (same boundaries: no production, no publication, no paid service).
- Confirm November's review priority (default: 3, after December and the pilot set).
- Decide the sound policy (`AUDIO-SOUND-CATEGORIES.md` §Requests) before November items that need real sounds.
