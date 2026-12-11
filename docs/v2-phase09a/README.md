# Phase 09-A: final release preparation and controlled family pilot (2026-12-11)

Branch `claude/v2-phase09a` (integration worktree `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`), from tag
`v2-phase08.3-candidate` @5956c47. Streams merged: `claude/v2-p09a-audio`, `claude/v2-p09a-app`, `claude/v2-p09a-ops`.
Everything is local: nothing pushed, deployed, migrated in production, published or activated; no signing key used;
V1 unchanged; V2 disabled in production; FootRDC and SportRDC untouched; February content not started. No agent
listened to audio. No human, rights or production gate was closed by an agent.

**Verdict (Claude Code technical verdict, owner gate):** the technical candidate for the first controlled release is
ready and verified locally. **NO-GO for production activation today**: the pilot audio is not heard (351 files), the
educator and rights gates are open, R50 cannot be captured before 2026-12-12T15:40Z, the real restore drill and every
production step need the owner's separate authorizations. **CONDITIONAL GO** to start the owner's listening now and then
the first release procedure once its preconditions are met.

## Deliverables

| Topic | Document | Stream |
|---|---|---|
| Exact pilot manifest (27 lessons, 373 files) | `PILOT-MANIFEST.md` | audio |
| Full pilot listening mode (pilote / comparaison / références), playback gate | `PILOT-LISTENING.md` | audio |
| Re-registrations, refused files, edition 3, review fixes | `AUDIO-CORRECTIONS-09A.md` | audio |
| Missing authentic sounds in the pilot window (none) | `MISSING-SOUNDS-PILOT.md` | audio |
| Date-independent pilot access (migration 0032) | `PILOT-ACCESS.md`, `rollback-0032.sql` | app |
| Browser verification (Chromium, WebKit, Firefox) | `PILOT-BROWSER-VERIFICATION.md` | app |
| Real-device checklist (French) | `CHECKLIST-APPAREILS.md` | app |
| Production readiness with evidence | `PRODUCTION-READINESS.md` | ops |
| First production release, step by step | `FIRST-RELEASE-PROCEDURE.md` | ops |
| Staged rollout 1 → 3 → 5 households | `STAGED-ROLLOUT.md` | ops |
| Gates prepared (updated §6) | `deploy/ovh/V2-RELEASE-GATES-PREPARED.md` | ops |
| QA/QC, reviews, final chain | `QA-QC.md` | coordinator |
| Debt register | `DEBT-REGISTER.md` | coordinator |
| Owner guide (French) | `GUIDE-PROPRIETAIRE-09A.md` | coordinator |

## Local URLs

| Page | URL |
|---|---|
| Application (owner preview, simulated school date; unchanged in 09-A) | http://localhost:4500 (test panel http://localhost:4500/__test) |
| **Full pilot listening queue** (build `5370d5696942b7db`) | **http://127.0.0.1:4399/pilote.html** |
| Comparisons (edition 3, COMPARE-1-INTRO, COMPARE5, plyː pairs) | http://127.0.0.1:4399/comparaison.html |
| References (6 names, Malia question) | http://127.0.0.1:4399/references.html |
| Earlier pages, unchanged | http://127.0.0.1:4397/ · http://127.0.0.1:4398/controle.html |

The 08.3 page that was on 4399 is retired (its state stays in the browser; the owner's exports of 2026-12-10 are
archived in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/owner-export/`). Launcher
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/demarrer-teka.command` now starts the 09-A page (backup
`demarrer-teka.command.bak-083`). The pilot-programme mode (0032) runs in canonical mode and was verified on the test
rig, not on the 4500 preview.

## Evidence

`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/` : `owner-export/`, `audio/`, `app/`, `ops/`,
`final/chain/` (final chain at 1c99e63), `final/coord-6b173b0/` (targeted reruns on the merged head),
`review-independent-8` … `-16/`.
