# Phase 04, batch 01: progress QA

Status on 2026-12-05: **technical checks recorded; formal gates open**. Lint and typecheck are green after corrections. A full WebKit rerun of the original Phase 03 suite is pending.

This note records results already reported as verified. No test was rerun to write it. The proof covers the active local scope only, not external environments, production or October.

## Base

- Accepted base commit: `6d45eecbf00e583d235c19072b7f637137a3616d`
- `phase01.css` is untouched.

## Coverage and catalogue

- Matrix: 66 exact entries, 22 each.
- Batch split: 15 / 15 / 15 / 15 / 6.
- Audio: 155 candidate references to 154 unique WAV files, with zero clipped samples. Durations run from 1.416 to 9.754 seconds.
- Illustrations: 50 newly staged illustration IDs.
- The candidate catalogue is offline.

These are technical and media checks only. They are not pedagogical, listening or rights approval.

## Browser checks

### Lesson gameplay

- Chromium completed the 12 new lessons.
- Dates tested: September 1, 2, 4 and 7. **September 3 was not covered by this run.**
- Combined browser assertions: 1657 (454 + 419 + 380 + 404).
- Screenshots: 96.
- No axe violations.

### Tutorial and library

- At the end of the work, 4 Chromium and 4 WebKit tests passed.
- 15 selected responsive scans of the actual pages showed zero axe violations and zero overflow.

### Original Phase 03 suite

- Chromium: 4 of 4 passed.
- WebKit, initial run: 3 of 4 passed, with one transient contrast finding.
- Independent WebKit follow-up: 8 repeated checks in total, across baseline and integrated, found no contrast violations.
- Full WebKit rerun: **pending**. The follow-up checks do not replace it.

## Baseline and local publication

- Three separate, independent comparisons between ports 4366 and 4368 matched exactly on edition, content and pinned media, including the previously accepted v2 art.
- Full gameplay for that baseline had been accepted previously.
- The local editorial publication released exactly 12 lessons.
- The baseline is unchanged, with the 3 prior lessons.
- Library revision made zero writes.

## Automated tests

| Check | Status |
| --- | --- |
| Unit tests | 1458 passed |
| Focused integration tests | 29 passed |
| Full integration | 889 passed, 23 skipped |
| Curriculum rerun (isolated localhost, canonical `ci`) | 32 of 32 passed |
| Integration, unique tests across both runs | 891 passed, 21 pre-existing skips |
| Lint, after corrections | Green |
| Typecheck, after corrections | Green |

Of the 23 skips in the full run, 2 were caused by a wrong canonical name. The curriculum rerun included both, and they passed.

## Evidence and local access

Evidence is kept under `/Users/Apple/Documents/AppDev/Flutter/teka_edu/docs/v2-phase04/`:

- `visual-reference`
- `feature-qa`
- `batch-01`

Local link: <http://localhost:4368/app/pilote>

No real identities or credentials are involved.

## Open formal gates

These remain as set by the owner:

- Qualified French / Cycle 1 review
- Listening review
- Illustration rights
- Testing on actual physical devices
- Backup restoration
- Realistic capacity, while FootRDC retains priority

## Human decisions

Human decisions are separate from the technical results above. This note records no approval, sign-off or publication decision beyond the local fixture publication.
