# Phase 08: automated French audio QA and first production release readiness (2026-12-09)

Owner order « TEKA EDU V2 — PHASE 08 ».
- Branch: `claude/v2-phase08-release`, from `v2-phase07d1-candidate` (7c94034, verified complete before starting).
- Everything is local. Nothing was pushed, deployed, migrated in production, published or activated.
- February 2027 is not started.
- AI reviews are not human approval, and no human gate was closed.

**Readiness answer: NO-GO** (see `readiness/GO-NO-GO.md`). The technical base is sound locally. The answer stays NO-GO
for three reasons:
- the human gates, R45 (release mode), the off-site and restore drills, and the time-bound monitoring evidence (not
  before 2026-12-12 15:40 UTC) are still open;
- the audio QA leaves 3,839 files that need a person to listen;
- the owner has not yet approved the audio policy.

## What was delivered

| Area | Result | Docs |
|---|---|---|
| TEKA Audio QA | Local, free toolchain (`tools/audio-qa/`): word recognition, phoneme recognition, forced alignment, acoustic and prosodic checks, a resumable cache, a correction loop | `audioqa/README` (in the tool), `audioqa/TOOLS-AND-LICENSES.md` |
| Calibration | v2, after a fresh review (1 BLOCKER and MAJORs in v1, all fixed). Split by text; tuning code committed; held-out set evaluated once. Recall 0.979 on mostly synthetic labels. Unreliable categories always go to a human | `audioqa/CALIBRATION.md` |
| Batch Sep–Jan | 4,726 items (round 2, after a second fresh review): 839 AUTO_PASS, 3,839 human review, 48 AUTO_FAIL, 0 unverified. 62 lessons built as unpublished correction candidates (dry run 54/54) | `audioqa/BATCH-SUMMARY.md` |
| Corrections | 94 new versions (re-decided under v2: 0 pass, 88 human review, 6 fail) + 35 forbidden-liaison re-renders (scoped rule, all escalated); 89 bound into 62 lessons by a builder dry run (built_unapproved). Nothing published | `audioqa/CORRECTIONS.md` |
| Review page | `http://127.0.0.1:4398/controle.html`: totals, filters, play the flagged passage, original against candidate, accept/reject/comment, AUTO_PASS sample; WebKit and Brave 32/32 | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/site` |
| Linguistic engine | `teka_audio.lingref`: 88 rules with sources (OQLF, Académie, CNRTL), with acceptable variants. 0 change to current voice requests. 186 suspected defects, 31 human-review forms | `linguistic/README.md` |
| Release gates | 60 gates taken from the canonical documents, each with evidence; GO/NO-GO; staged rollout and rollback plan; lessons-318 reconciliation (291 include, 11 replace, 16 exclude); release-mode proposal (R45) | `readiness/` |
| Release fixes | R03: 0023→0031 with the production tool. R10: exact V1 image on V2 data. R05: readiness requires the V2 objects. R04/R06/R09: runbooks agree. R44 measured (not met as written). Upgrade rig r3: 74/0 | `readiness/RELEASE-GATES.md`, `readiness/R44-LAUNCH-BUDGET.md` |

## Paths

- Docs: `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase08/`.
- Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/` (`audioqa/`, `linguistic/`, `readiness/`,
  `relfix/`, `final/`).
- Models: `/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models/` (outside Git).
