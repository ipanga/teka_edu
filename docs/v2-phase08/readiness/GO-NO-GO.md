# Phase 08: GO / NO-GO draft, first V2 production release (2026-12-09)

**Current answer: NO-GO.**

This is a Claude Code technical draft. The owner decides. Production is unchanged and V2 stays disabled.

The technical base is sound **locally**:
- 07-D.1 chain green;
- 0031 rehearsed with the exact V1 image;
- isolation, permissions, enrollment and the 5-household cap re-run on `f7b27be`: integration 306 passed, 0 failed.

It is not yet releasable, because:
- every human gate is open;
- several ops and code gates are not met;
- the 14-day monitoring window has not elapsed.

Gate details and evidence: `RELEASE-GATES.md`. Procedure: `ROLLOUT-PLAN.md`. Lessons:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/readiness/lessons-318.json` and `lessons-318-SUMMARY.md`.

## Why NO-GO

**Technical blockers (Claude Code can close these locally, then a fresh-context review):**
1. **R45, release mode.** The offline-signed first-release mode cannot deploy a later image. The `github_environment`
   mode needs a ruleset re-review. Without this, no 07-D.1 image can reach production.
2. **R04 and R05: met locally (relfix, 2026-12-09; reviewed by a fresh-context session, 0 blocker / 0 major).**
   - The runbooks now agree: migrate 0024–0031 (applied 8) before the app; final tag 0031; down chain 0031→0027;
     no preflight for the V1 rollback.
   - Production readiness requires the 8 V2 objects (candidate 503 at 0023, 200 at 0031).
   - Remaining: rerun on the final RC.
3. **R03: met locally.** The production DB tool's `migrate` took a production-shaped 0023 database to 0031:
   "applied 8, 32 recorded", refusals change nothing (`upgrade.sh`). Production execution: R58, owner.
4. **R10: met locally.** The exact V1 image serves a 0031 database holding V2 learner rows; V2 rows are untouched.
   Caveat: the rows were SQL-seeded, not written by the V2 app.
5. **R44: not met as written.**
   - First activity visible at p75 416 ms.
   - Answers usable at p75 4.8 s, because audio-dependent answers wait for the instruction clip to end.
   - 1 of 9 day×grade combinations is over 1 MiB (WAV prompts, ~335 KB pictures).
   - Decisions needed: metric definition (owner/QA); media pipeline (`R44-LAUNCH-BUDGET.md`).
6. **R24 and R30.**
   - Placeholder sounds must not ship. The affected lessons are excluded or replaced (see lessons-318).
   - No credits page exists.

**Operational blockers:**
- R48: off-site OVH S3 never observed (TD-25).
- R49: no complete-loss restore drill.
- R50: the G6 capture is **not before 2026-12-12T15:40Z**.
- R51: capacity review follows G6.

**Human gates (open):**
- R25–R29: rights G4, per asset class;
- R31–R33: educator G5a, TD-40, illustrations G5d;
- R34: audio QA policy;
- R35: listening G5b;
- R36 and R37: voice and format;
- R40–R42: child, owner and device tests;
- R54: calendar re-check;
- R56: past-date rule;
- R18: DRC legal;
- R08 and R14: residual acceptance.

## Audio QA results (slot for the coordinator)

> **[TO BE FILLED BY THE COORDINATOR. Phase 08 audio-QA stream results are pending.]**
> - Toolchain version, calibration set, held-out result (precision and recall against human decisions):
> - Clips processed (Sep 2026–Jan 2027) / AUTO_PASS / NEEDS_HUMAN / FAIL:
> - Targeted regenerations proposed (as new versions):
> - Effect on lessons-318 dispositions:
> - Policy proposed for owner approval (R34). Reminder: AUTO_PASS is never human approval, and the sensitive-audio
>   listening (R35) stays human.

## Lessons (proposal, `lessons-318-SUMMARY.md`)

The 318 lessons split as follows. This is a proposal. Nothing is approved or excluded until the owner and the educator
decide.

**291 `include_pending_human_gate`.** These lessons carry only the gates that apply to every lesson: G4, G5a, G5b,
G5e/f/g, G9 and G11.
- 49 of them also have a lesson-specific item.
- 42 of those have sound-sensitive clips that need priority listening.

**11 `replace`.** These lessons would ship a corrected edition.
- The 10 lessons with 07-D.1 candidates:
  - 2026-09-03 PS and MS move to edition 3;
  - 8 other September lessons move to v2.
- PS 2027-01-08 would use the accepted real recordings `poussin-c1` and `chat-c3`. Those recordings are not yet
  integrated, and their rights (G4) are open. The alternative is to exclude this lesson.

**16 `exclude`.** In each of these lessons, a scored item has no usable sound.
- Phonemes: GS 10-12, 10-30, 12-03, 12-15 and 12-30.
- Word pairs and model words: MS 11-11, GS 11-04, 11-13, 11-27 and 01-08, PS 01-15, GS 01-26, MS 01-28.
- Instruments: GS 12-14.
- Animals without a genuine recording: PS 11-02 and PS 01-25.

Each exclusion leaves a calendar gap. Filling those gaps is the owner's decision.

**Media in these packages:**
- 4,431 TTS clips;
- 583 AI illustrations;
- 157 project-made cards;
- 0 real or synthetic sound files.

## Decisions the owner must make

**Rights and content:**
1. Rights G4: answer `docs/v2-phase06/QUESTIONNAIRE-DROITS.md`, covering AI illustrations, Oka and Phase 01 art, the
   TTS voice and checkpoint, real animal sounds (CC BY-SA attribution), territory, and free or paid. Approve the
   credits page text.
2. Sound policy (G5c and TD-36): a consented recording, CC0, or voice imitation for the phonemes /s/ /ʃ/ /m/ and the
   missing goat and snake. Otherwise, accept the proposed exclusions.
3. Accept or amend the lesson exclusions and replacements in `lessons-318-SUMMARY.md`. This covers the 16 corrected
   candidate editions: publish edition 3, or exclude.
4. Approve or reject the automated audio validation policy (R34), after reading the slot above.
5. Voice B as final (G11); Opus with MP3 fallback (TD-5); targeted regeneration for TD-41.

**Pilot and residuals:**
6. Past dates rule (R56): give pilot families full catch-up of September to early-December lessons, or start at the
   pilot date.
7. Accept the residuals: TD-32a (R08); TD-22, TD-27 and TD-28 (R14); the read-only p95 caveat (R52); the V1 28 px
   cells (TD-35).
8. The OVH off-site decisions (`docs/v2-phase07c/ops/README.md:361-381`); the RTO objective; the restore drill.
9. Name the pilot: up to 5 households (their UUIDs), grades, start date, window, watcher and stopper, and stop lines
   (R57). Supervised child tests (R40). Real devices and Safari (R42). Owner acceptance (R41).
10. DRC legal items (R101): launch with them known, or wait.

**People the owner must appoint:**
- A qualified educator, for G5a and TD-40.
- A native French listener, for G5b.
- A calendar reviewer, for R54.

## Owner authorizations needed, in order (none granted)

**Before the release:**
1. Push the reviewed commit, then run `release-candidate` and `release-approval` (R46). Resolve the release mode first
   (R45).
2. Read-only G6 capture with the Grafana UI. Better Stack export (R50).
3. Read-only `verify` of the production migrator (step 3a).

**Release stages (step references are to `ROLLOUT-PLAN.md`):**
4. Pre-change DB snapshot and receipt validation (step 2a).
5. Migration 0024→0031 (step 3b), as its own stage.
6. Deploy of the web image with V2 off (step 2b / 3c).
7. A signed `calendar` envelope, then signed `publish` envelopes. Each canonical edition needs its approval. Then the
   post-publication media backup (step 3d).
8. Signed `invite` envelopes for at most 5 households. The `v2-enable` configuration change. Signed `activate`
   envelopes, `read-only` then `on` (step 5).

**Possibly later:**
9. A SportRDC CPU step 1.00→0.85, only if G6 shows it is necessary.
10. A wider rollout. That needs a new migration, because the cap is 5.

## What would change the answer to GO (pilot of at most 5 households)

All of these are needed:
- every NOT MET gate in `RELEASE-GATES.md` is closed, with evidence on the final RC;
- G6 is captured and the capacity review accepts it;
- G4 is decided for every class of media that ships;
- an educator has accepted every lesson that ships;
- the sensitive audio that ships has been listened to;
- the audio QA policy is approved;
- supervised child tests and real-device tests are done;
- the owner signs the pilot authorization (R57).

Lessons that do not meet these conditions are excluded transparently. They are never approved silently.
