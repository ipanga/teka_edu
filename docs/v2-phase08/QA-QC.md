# Phase 08: QA/QC record (2026-12-09)

**Technical verdict: PASS WITH BLOCKERS for the phase work.** The release readiness answer is **NO-GO** (see
`readiness/GO-NO-GO.md`). Self-checks are not independent. Fresh-context reviews are AI reviews, not human approval.

## Final run on `620ad32` (app code identical at the tagged head)

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/final/chain-620ad32.progress`

| Check | Result |
|---|---|
| tsc / eslint | 0 / 0 |
| Unit | 1837 / 1837 |
| Catalog selftest | ok |
| Integration | 963 passed, 28 skipped, **1 failed**: `mail-outbox.test.ts`, real Mailpit, `abandoned_not_accepted` while the audio batch loaded the machine. Rerun alone 3 times: 37/37 each (`mail-outbox-rerun-1..3`). The file did not change this phase; it is recorded as sensitive to load |
| Lab-purpose | 21/21 |
| V1 e2e (host) | 85/85 |
| Family e2e | Chromium 2026-11-10: 23/23. WebKit 2027-01-20: 18 passed + 5 skips that depend on the day |

## Stream checks

**Readiness:** integration 306/0, with 21 lab-only skips (isolation, permissions, enrollment, 5-household cap).

**Release fixes:**
- Upgrade rig: r2 72/0, r3 74/0. r1 is a recorded failure of the rig's own check.
- R05 tests: 26/26 unit; integration 18 passed and 21 skipped.
- R44: 27 cold and 27 warm samples.

**Linguistic:**
- Container: 134 tests OK, 10 skipped (covered by the historical runner, 4/4 + 6/6).
- Host: 68 tests.
- 0 change to voice requests for 70 + 16 + 4,665 texts.

**Audio QA:**
- 20 unit tests.
- Site check: WebKit 32/32 and Brave 32/32. The first v2 run failed (20/32) on a WebKit `preload` bug, which is fixed.

## Fresh-context reviews

1. **Release fixes** (health, upgrade kit, runbooks, release mode): 0 BLOCKER, 0 MAJOR, 6 MINOR. All fixed (`ff8627d`) and proven by r3.
2. **Audio QA calibration:** 1 BLOCKER and 6 MAJOR in v1:
   - unreliable categories could AUTO_PASS;
   - silent downgrades;
   - tuning code not committed;
   - text leakage between splits;
   - mostly synthetic labels;
   - sampling that bounded nothing.

   All are addressed in v2 (`5355a07`, `3ffe59d`, `bc165d5`). A second fresh review confirmed the BLOCKER resolved and found 2 MAJOR (glide downgrade; v2 held-out reuse not disclosed) and MINORs. All were fixed in round 2 (`1ac4797`, `e3c7092`, `37b03f7`): audio-qa 24/24, container 137 OK, site 32/32 in WebKit and Brave. Round 2 has not been re-reviewed.

## Not verified

- No human listening; no educator, rights or device tests.
- No production access.
- Firefox only through earlier probes.
- The licence chain of the WavLM base model beyond its model card.
- Round 2 of the audio QA was not re-reviewed by a fresh session.
