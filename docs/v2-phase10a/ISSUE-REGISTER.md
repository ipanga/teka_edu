# Phase 10-A: production family-use issue register

Owner-reported issues from the private pilot (production, the owner's household only, since 2026-12-12 12:35 UTC).
Claude Code maintains this file. One row per issue; never delete a row, close it with the fix and its evidence.

**Baseline (affected version for every issue until a later release or content version is recorded):**
- app release `91922b753d8dac55d56b9dba1085733b1e2eaada`;
- web image `sha256:0ee50780…`;
- DB `0032_v2_pilot_programme`;
- content: pilot package `e164344b…`, media manifest `758206a9…`, audio gate `5410343c…` (policy 2.5).

## Categories
`PARENT-UX` parent usability · `CHILD-UX` child-facing UI · `ILLUSTRATION` incorrect image · `PRONUNCIATION` audio ·
`PEDAGOGY` inconsistency · `AVAILABILITY` lesson availability · `PROGRESS` progress recording ·
`COMPAT` browser/device · `ADMIN` administration · `PERF` production performance.

## Handling rule (for every issue)
1. Record it: date, the reporter's words, device and browser, child's grade, lesson date, time.
2. Identify the affected version: the release, and for content issues the lesson edition and media sha.
3. Reproduce it locally: the local rig with the same release and package. Never reproduce on production with child data.
4. Choose the smallest correction:
   - **content only** (text, image, audio): a new content version through the signed publication workflow. Media are versioned and never overwritten; learner history stays attached to the old edition.
   - **application code**: a new signed release through `teka-release.sh deploy`, with the rollback target kept.
   - **audio**: regenerate locally (free TTS, phoneme rules), re-run automated QA (policy 2.5). If the defect is consequential and unresolved, exclude that activity or lesson; never block the rest.
5. Test it: targeted tests and the local gated rehearsal. Then get the owner's authorization for the production step.
6. Close it with evidence. Severity S1 = a child cannot play or data is at risk (handle the same day, rollback allowed without a signature); S2 = wrong content or a blocked feature; S3 = cosmetic.

## Register

| ID | Date | Category | Severity | Report (owner's words) | Device / browser | Affected version | Reproduced locally | Correction | Status |
|---|---|---|---|---|---|---|---|---|---|
| — | — | — | — | No issue reported yet (pilot active since 2026-12-12 12:35 UTC) | — | — | — | — | — |

## Known limitations (not defects; already recorded)
- KL-1: 24 lessons only (2026-09-01…09-11); MS 09-02, PS 09-09 and GS 09-09 were excluded on audio grounds. After pilot day 9 the clock stays on the last date (PROGRAMME-EXTENSION.md).
- KL-2: pause, resume and replay were verified locally (09-A.1 rehearsal), not yet in production until the owner's use confirms them.
- KL-3: educator validation, media-rights declaration and supervised child test are pending (human gates, never closed by an agent).
