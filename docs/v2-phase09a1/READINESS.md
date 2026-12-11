# Phase 09-A.1: automatic audio acceptance and accelerated release — readiness

- **Owner directive:** 2026-12-11.
- **Branch:** `claude/v2-phase09a1`, local, from `v2-phase09a-candidate` (ba8a8ea).
- **Technical verdict (Claude Code):** PASS WITH BLOCKERS. The candidate is ready locally. Production is NO-GO until the owner gives each production authorization (AUTHORIZATIONS.md).
- **Verification:** the development work is self-verified. A fresh-context review and a fix check were done by other Claude sessions, which is not human review.
- **No production action:** nothing was deployed, published, migrated, activated or pushed.

## Frozen candidate

Folder: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/freeze-final-2/`.

| File | Content |
|---|---|
| `inputs/` | every input to the build, hashed in the state |
| `acceptance-state.json` | the acceptance state |
| `critical-queue.json` | the critical-only queue |
| `audio-gate-pilot.json` | the release audio check for the pilot |
| `lesson-eligibility.json` | lesson-level eligibility |
| `build.exit` | the build receipt |
| `FREEZE.SHA256SUMS` | checksums of everything above |

- **Policy:** `teka-audio-acceptance/1.2.1` (see AUDIO-ACCEPTANCE-POLICY.md).
- **Pilot manifest:** `inputs/pilot-manifest-09a1.json`, sha `50ea0e70…`, in schema teka-v2-p09a1-pilot-manifest/1.
  - 27 lessons and 373 audio files.
  - 18 slots are new candidate editions that only move audio refs to their bounded-regeneration versions (`pilot-edition/regen/`).
  - The 09-03 GS lesson uses edition 4.
  - Two slots are combined 07-D.1 + r5 corrections.
  - 6 slots use the 07-D.1 corrected editions.

## Measured results (frozen state)

| Scope | Files | HUMAN_ACCEPTED | AUTO_ACCEPTED | HUMAN_REVIEW_REQUIRED | REGENERATION_REQUIRED | BLOCKED |
|---|---:|---:|---:|---:|---:|---:|
| Pilot 2026-09-01…11 | 373 | 28 | 306 | 39 | 0 | 0 |
| Sept–Jan shipping | 4,445 | 79 | 3,287 | 1,041 | 33 | 5 |

- **Bounded regeneration** (≤ 3 attempts, new versions, nothing overwritten): 1,201 files in, 627 cleared (pilot 31/68), 574 exhausted, 5 failed critically on every attempt.
  - 12 December GS units cannot be produced by synthesis; they need a human recording.
- **Listening queue:**
  - Pilot: 39 files, 0.55 h at 51 s per decision or 0.31 h at 29 s.
  - Sept–Jan: 1,041 files, 14.75 h at 51 s or 8.39 h at 29 s.
  - Pilot old workflow: 351 files (≈ 5.0 h at 51 s).
  - Sept–Jan old workflow: all 4,445 shipping files (≈ 63 h at 51 s), minus the 79 already heard.
- **Lessons (audio only):**
  - Pilot: 7/27 eligible now; the other 20 are decided by the 39-file listening.
  - Sept–Jan: 44/318 eligible now; 234 more depend only on listening; 24 still need regeneration or are blocked; the 16 missing-asset lessons are excluded.
- **Unplayed owner accepts now auto-evaluated:** 851 of the unplayed 08.3 accepts are AUTO_ACCEPTED on automated evidence. None is counted as listened.

## Reviews

- **`phase09a1/review/REVIEW-09A1.md`:** independent fresh-context review. 0 blockers, 5 major findings (M1–M5), 9 minor (m1–m9).
- **`phase09a1/review/FIXCHECK-09A1.md`:**
  - M1, M2, M3, M4, m1, m2, m6, m7 and m8 are fixed.
  - M5 was partial; 1.2.1 completed it (human_track).
  - New N1 (MAJOR: quoted targets in positive feedback) was fixed in 1.2.1, with tests.
  - N2 and N3 were fixed in 1.2.1.
  - Open items (minor, in the debt register): m3 for `--lessons` mode, the m4 conflicting withdrawal in the ledger, m5, m9 enforcement, N4 and N5.
- **The 1.2.1 delta** after the fix check has not had a second fresh-context check. Every change it makes is covered by tests.

## Tests run (this phase)

| Suite | Result |
|---|---|
| audio-qa unit (system python) | 171 run; 1 import error (numpy is absent on the system python: `test_plusverify`, environment) |
| audio-prep unit (system python) | 200 run, 75 skipped (voice, Docker); 1 import error (numpy: `test_p07b1`, environment); after the fix, 0 failures |
| release-candidate | 37 OK, including the 13 audio-gate tests |
| R51 tool | 11 tests (OPS stream) |
| integration (APP stream) | 40/40 with the new audio-correction suite 8/8; unit 39/39 |
| site | Chromium 39/39, WebKit 39/39 on the draft build |

The final site build was not re-run in a browser: its pages are byte-identical; only the data differs.

## Owner pages (local, 127.0.0.1:4452, build e14082c4634ef1d1)

- `index.html`: the policy in French.
- `critique.html`: the critical-only queue, pilot first.
- `corrections.html`: « Signaler un problème », covering all 4,445 Sept–Jan files.

## Blockers to the first controlled release

1. **Pilot listening:** 39 files (owner).
2. **Educator and rights gates:** G5a, G4 for the released lessons (human).
3. **Production authorizations:** in order, starting with AUTH-ROLE (AUTHORIZATIONS.md). Before R50 there is no window earlier than 2026-12-12T15:40Z. R51 memory headroom is 456–478 MiB against a 435 MiB stop line (arithmetic, not measured).
4. **Operator enforcement:** the publication operator does not run the audio gate itself. It is a procedure step (FIRST-RELEASE-PROCEDURE §13). Wiring it into `v2-release.ts` is a reviewed-code change still to be made.
