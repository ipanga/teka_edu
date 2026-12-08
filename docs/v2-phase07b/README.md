# Phase 07-B: unified user experience, French audio quality, architectural readiness (2026-12-08)

Status: **stopped at the owner acceptance gate.** February 2027 not started; nothing requested for production.
Branch `claude/v2-phase07b-unified-experience` (local, unpushed), worktree
`/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`; merged sub-branches `claude/v2-phase07b-ops`,
`-content`, `-audio`. Candidate tag: `v2-phase07b-candidate`.

## Deliverables (order § 13)

| # | Deliverable | Where |
|---|---|---|
| 1 | One URL | http://localhost:4500 (start: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/start.sh`) |
| 2 | Credentials | `GUIDE-PROPRIETAIRE-07B.md` § 1 (all fictional accounts, one test password) |
| 3 | 3-grade account | `parent.exemple@exemple.test`: Amani PS, Bisi MS, Kito GS; 22 completed days each; Bisi interrupted on 2027-01-20 |
| 4 | Test-only date selector | http://localhost:4500/__test (gateway process outside the app; production has none) |
| 5 | Libraries | per child, from the garden « Bibliothèque »; 318 lessons, 106 dates per grade |
| 6 | Voice comparison page | http://127.0.0.1:4397/ (start: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio/start-listening.sh`); `audio/FINDINGS.md` |
| 7 | Unified experiences | family (Qui joue ? · Calendrier · Progression · Mes enfants · Mon foyer · Mon compte), child screens, staff dashboard `/pedagogie/pilote/tableau` |
| 8 | French guide | `GUIDE-PROPRIETAIRE-07B.md` |
| 9 | Screenshots + QA/QC | `QA-QC.md`; `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ux/{before,after-final}` |
| 10 | Architecture + debt | `ARCHITECTURE-AND-DEBT.md`; reviews `REVIEW-07B-APP.md`, `REVIEW-07B-OPS.md` |
| 11 | Docs | this folder, `ops/`, `audio/`, `docs/v2-january/` (Q-5..7), `docs/v2-phase06/OPEN-GATES.md`, `docs/PHASE_STATUS.md` |
| 12 | Git checkpoint + backup | tag `v2-phase07b-candidate`; bundle under `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-checkpoint/` (SHA-256 alongside) |

## Owner decisions requested
1. Accept or reject the application (guide parcours A–E) and the corrected audio samples.
2. « ch »: sound [ʃ] or letter names? « plus de » without negation: [plys] or [ply]?
3. Accept the three small changes visible to V1 households (`QA-QC.md` § 4).
4. Before production (later): B1 install + restore drill authorization; TD-4 manifest cap; TD-5 audio format;
   recordings for sustained sounds, scored pairs and animal cries (adult speaker, written release); siwis rights.
