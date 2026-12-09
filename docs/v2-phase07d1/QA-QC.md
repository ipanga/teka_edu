# Phase 07-D.1: QA/QC record (2026-12-09)

**Verdict: PASS WITH BLOCKERS.** All technical checks pass. The blockers are human gates that no agent can close:
- owner acceptance;
- listening to the 16 candidate clips and 7 real-sound candidates;
- educator review of the assessment classification and of the 16 corrections and 30-proposal triage;
- rights G4/G5;
- supervised device tests.

Self-checks by the stream agents are not independent. The fresh-context reviews below are AI reviews, not human
approval.

Code head: the app code (`src/`) is identical at `68e0ca9` (final run) and at the tagged head. The commits after
`68e0ca9` touch only the rehearsal kit, the Firefox probe, tests and docs.

## Consolidated final run, `68e0ca9`

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/final/` (`chain-68e0ca9.progress`).

| Check | Result |
|---|---|
| tsc / eslint (`src tests scripts`, 0 warnings) | 0 / 0 |
| Unit | 1836 / 1836 |
| Python media-backup | 122 tests OK |
| Catalog selftest (TD-33) | ok: 4 pairs, 8 negatives |
| Integration | 960 passed, 28 skipped (21 lab-only production-purpose + 7 media-history; both run separately below), 0 failed |
| Lab-purpose / media-history | 21/21, 7/7 |
| V1 e2e (`tests/e2e`, host, port 3100) | **85/85** (first run since earlier phases; 2 specs aligned first, see TD-38) |
| Family e2e, Chromium 2026-10-14 / 2026-11-10 / 2027-01-20, WebKit 2027-01-20 | 18 + 5 skipped / **23 + 0** / 18 + 5 / 18 + 5 |
| Sound-test repeats | Pointed at 2026-10-14, where 5 of the 6 sound tests skip (no matching lesson that day): 1 passed + 5 skipped ×3. **Targeted rerun on 2026-11-10: 6/6 ×3** (`sound-repeat-1110-68e0ca9-*`) |
| Accessibility suite | 47/47 Chromium, 47/47 WebKit |
| Perf (statement counts) | exit 0 |
| 318 lessons, Chromium | 318/318, 106 dates, 942 activities |
| WebKit sample | 21/21, 7 dates |
| Native Firefox 161 | First run **3/3 failed**: the probe was not waiting for the new "heard" lock. Probe fixed (`docs/v2-phase05/native-firefox.mjs`, as `play-day.cjs`); rerun 3/3 days, 0 failures. Both records kept |

The skips on 2026-10-14 and 2027-01-20 depend on the content: those days have no lesson that starts with two
audio-dependent activities.

## Stream checks

- **Player** (`09ecedb`…`c8100ee`):
  - Unit 1827; integration 960/0/28; e2e 2026-11-10 23/0.
  - Rollback demo with real 07-D records: receipt `demo exit=0`.
  - Owner preview at 0031: preflight exit 0 "safe", 671 runs.
  - Evidence: `phase07d1/player/`.
- **Audio** (`ff9282b`…`32d898c`):
  - 10/10 historical-package tests; container suite 116.
  - 0/70 screens and 0/16 candidates change under rules d1.1.
  - Listening site 25/25 in WebKit and in Brave.
  - Evidence: `phase07d1/audio/`.
- **Content** (`f207776`…`829f2f9`):
  - Builder unit tests 74/74; 9 new edition-n tests that fail before the change.
  - Dry run 29/29.
  - Rehearsal 07-B 84/84; release replay 07-B.1 84/84.
  - Edition-2 provenance 17/17.
  - Evidence: `phase07d1/content/`.
- **UI** (`3f031eb`…`37acb35`):
  - a11y 47/47 ×2; family e2e 19 + 1 skipped.
  - V1 axe: 7 contrast violations → 0.
  - Usability walk at 390 and 1440 px; one blocking defect found and fixed.
  - Evidence: `phase07d1/ui/`.
- **Release** (`36a04df`…`e044179`):
  - Systemd lab r11: 105/105.
  - Rehearsal r9 (0031 head, exact V1 image `sha256:f3000c6b…`): run 158 + 1 NOT_EXECUTED, smoke 29 + 1, operator/B2 102 + 1, 0 FAIL. RTO 13.8 s, RPO 2.4 s. Secret scan 47/0.
  - Earlier records r6 (no amd64) and r7 (outdated expectation) are kept.
  - Evidence: `phase07d1/release/`.

## Fresh-context reviews (AI, read-only)

1. **Content stream**, builder edition-n: 1 MAJOR (fails safe) and 3 MINOR, fixed in `26fe3f9`.
2. **Player stream**, 0031 and policy: 6 MINOR. M1 and M4 fixed; M2, M3, M5 and M6 recorded (`player/ROLLBACK.md` §8).
3. **Merged tree**, 0031/RLS/grants/guard, preflight, `production-db.ts`, builder, kit: **0 BLOCKER, 0 MAJOR**, 5 MINOR.
   - MINOR-1, 2 and 5 documented (`c8100ee`).
   - MINOR-3 and 4 fixed in the kit (`37c2d70`, `495af56`).
4. **Rehearsal kit diff** `3296fe9..cf2ec58`: 0 BLOCKER, 0 MAJOR, 4 MINOR. All fixed in `e044179` and proven by r9.

## Owner preview

- Owner DB `teka_test_p07a_owner` was backed up before each change:
  - `phase07d1/preview-db-backup/teka_test_p07a_owner-before-0031.dump`
  - `…-before-07d1-app.dump`
  - checksums in `SHA256SUMS`
- 0031 applied as the migrator (32 migrations). Preflight safe.
- App swapped to `35e3913`; the previous app is kept as `app.prev-07d-243202a`.
- Brave walk: 52 visits, the only non-200 are the expected parent 403s on `/admin` (same as 07-D). Screenshots in `phase07d1/preview-check/`.
- 4397 serves the 07-D.1 listening page; `/septembre/` → `phase07d1/content/site`.

## Not verified

- Human listening, educator review, rights, real phones and tablets, a real screen reader.
- Real OVH S3 (TD-25).
- Exits 2 and 4 of the rollback preflight inside the rehearsal: covered by unit and integration tests only.
- The 0031 insert guard inside the rehearsal (seeded with triggers off; the guard is covered by integration tests).
- `migrate` with the 07-D production tools on a 0031 database (only `verify` was run).
- Firefox only through the native probe (TD-9); the calendar seven-column fallback was never exercised by the fixtures.
