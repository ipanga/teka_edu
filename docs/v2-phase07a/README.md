# V2 Phase 07-A: owner acceptance testing, UX quality, voice and architecture review

Branch `claude/v2-phase07a-owner-testing` (local, not pushed), from Phase 06-C `5c6a4a0`
(tag `checkpoint/phase06c-5c6a4a0`). Worktree: `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`.
February production: **suspended** (owner order). Production unchanged; V2 disabled; nothing deployed, migrated or published.

**Status (2026-12-08): ready for the owner's personal testing. Technical verdict: PASS WITH BLOCKERS** (Claude Code;
the blockers are the open human gates and the pre-production items B1/B2 of the architecture review). No human
acceptance is recorded or implied.

## Deliverables

| # | Deliverable | Where |
|---|---|---|
| 1 | Running local app (318 lessons Sep–Jan, real player and backend, isolated DB `teka_test_p07a_owner`, test date selector) | http://localhost:4500 · panel http://localhost:4500/__test · folder `/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/` |
| 2 | Accounts, URLs, restart | `GUIDE-TEST-PROPRIETAIRE.md` §1, §6 |
| 3 | Visual and usability audit | `UX-AUDIT.md`; screenshots `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07a-ux-audit/` |
| 4 | Blind voice comparison (25 utterances, A current / B improved / C alternative, −20 LUFS) | http://127.0.0.1:4396/ · `VOICE-COMPARISON.md` · key `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/voice-comparison-07a/key/reveal-key.json` (do not open before choosing) |
| 5 | Architecture review (fresh context) | `ARCHITECTURE-REVIEW.md` (2 BLOCKER, 3 MAJOR, 5 MINOR) |
| 6 | Prioritized improvement register | `IMPROVEMENT-REGISTER.md` |
| 7 | Corrections and regression evidence | below |
| 8 | French testing guide + feedback register | `GUIDE-TEST-PROPRIETAIRE.md`, `REGISTRE-RETOURS.csv`, `REGISTRE-RETOURS.md` |
| 9 | Docs + checkpoint | this file, `docs/PHASE_STATUS.md`, `docs/v2-phase06/OPEN-GATES.md`, `PROJECT_CONTEXT.md`; git bundle (see PHASE_STATUS) |

Also: `SOUND-RECONCILIATION.md` (registry 4,499 / 230 / 27 / 18 reconciled; stale docs and provenance gaps),
`MEDIA-HISTORY.md` (November media-root v1 vs v5: limitation reproduced, append-only strategy tested).

## Corrections (commits on this branch)

| Commit | Change | Verified by |
|---|---|---|
| 5af5a0b | UX-B1 class confirmation for new children; Q-1/Q-2 receipt hashes; Q-3/Q-4 Docker pin + guard | typecheck 0, lint 0, unit 1639/1639; browser before/after; F-1 real plan-only run (DB unchanged, hashes = bytes) |
| 16fe02b, 88b8712 | merge voice kit and media-history work | typecheck 0, lint 0 |
| 65048ca | media-history integration test runnable on the local env | integration 7/7 on a disposable DB (2 earlier attempts failed on env and a test child name; archived in the evidence folder) |
| 2ab9e9b | review M-1 (e2e helper), m-1 (wording), m-2 (disposition addendum) | typecheck 0, lint 0; **pilot e2e not re-run** |
| a7eec67 | V-3 level choice drawn twice | browser before/after |

Reviews (AI, fresh context; not human approval): `REVIEW-07A-QA-06C-FIXES.md` (last 4 fixes + January corrections:
0 BLOCKER, 0 MAJOR, 7 MINOR), `REVIEW-07A-FIXES.md` (this phase's fixes + media history: 0 BLOCKER, 1 MAJOR fixed, 6 MINOR).

Not run in this phase: the pilot Playwright e2e suite, the full integration suite, the 05-C rehearsal kit after the
Docker pin, WebKit/Firefox probes on this build. Preserved: lessons, hashes, decisions, learner progress (pilot table
fingerprints unchanged by the F-1 run; the preview DB is a clone, the 06-C DB is untouched).

## Waiting for the owner

Voice choice (A/B/C or none), sound/phoneme sources, the UX-1/UX-2/UX-3 parent-journey decisions, admin scope,
architecture B1/B2 scheduling, the content minors Q-5…Q-7. Open human gates unchanged: G4, G5a–G5g, G6, G9.
