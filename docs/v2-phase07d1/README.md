# Phase 07-D.1: targeted corrections and owner testing (2026-12-09)

Owner order « TEKA EDU V2 — PHASE 07-D.1 ». Branch `claude/v2-phase07d1-corrections`, built on `v2-phase07d-candidate`
(9751441). Five streams: player, audio, content, UI and release. Each was merged after its own checks. Fresh-context
AI reviews covered the security-sensitive and release code; one consolidated final run followed.

Everything is local. Nothing was pushed, deployed, migrated in production or activated, and V2 stays disabled in
production. February 2027 stays paused. No human gate was closed. AI reviews are not human approval.

Verdict: **PASS WITH BLOCKERS** (human gates only; see `QA-QC.md`). We stop at the owner gate.

## What changed

| § | Item | Result | Details |
|---|---|---|---|
| 2 | TD-32 rollback compatibility | Migration 0031 adds a side table, and new progress is written in the exact 07-C shape. 07-D rows are never rewritten. An enforced preflight refuses a rollback that would break, and a guarded down script refuses while records exist. Proven with real persisted 07-D records | `player/README.md`, `player/ROLLBACK.md` |
| 3 | Audio-dependent assessment | Each activity is classed as adult-guided, audio-dependent or visual. Audio-dependent answers open only after the instruction has been heard: a voluntary mute or a failure gives the adult fallback and « Passer sans évaluer ». The server refuses a skip on visual and guided activities. Assessed and not-assessed counts are shown everywhere; a lesson with every activity skipped stays unfinished | `player/README.md` §B |
| 4 | Narration | Rules `teka-rules/2026.12.09-d1.1` (« pas plus », « plus de », six/dix + mille, -oues/-ouent, ordinals, quoted sounds, lists). 0 of 70 screens and 0 of 16 candidates change, so nothing was re-rendered. 7 new real-sound candidates. /s/ /ʃ/ /m/ are labelled placeholders. All 10 historical-package tests run (10/10) | `audio/` |
| 5 | Content | 16 corrections as local candidate editions: 14 at edition 2, and A1/A2 at edition 3 through a new explicit, logged builder path. Demo leaks went from 32 to 0. Audio rendered, but nobody listened. Triage of the 30 proposals: 3 essential, 11 unnecessary adult involvement, 16 neutral. Edition-2 sources accepted as technical baseline. ps1202-3 kept; the 54 files kept. No playable edition changed | `content/README.md` |
| 6 | UI | Calendar ≥ 44 px on phones; collapsible Superadmin menu; audit-log cards; one class-label source; simpler session list; V1 chip contrast (Oka token); focus after staff navigation; usability walk at 390/1440 | `phase07d1/ui/screens/INDEX.md` |
| 7 | Checks | Off-site lab 105/105 (TD-30). Audio 10/10. TD-33 full catalogs, rehearsal r9 0 FAIL. TD-37 reseeded. TD-32 proven on real records. Two fresh reviews; final run below | `QA-QC.md` |
| 9 | Owner testing | 4500 updated (DB backed up, then 0031 applied; preflight "safe"); 4397 serves the 07-D.1 listening page with `/septembre/` → the candidate page; Desktop shortcut kept | `GUIDE-PROPRIETAIRE-07D1.md` |

## Incident (recorded)

The off-site systemd lab container (privileged) cleared Docker Desktop's binfmt handlers, removing Rosetta amd64
support (runs r8–r10 of the lab).
- Cause fixed: the lab image masks `systemd-binfmt`, and a step asserts the handler list is unchanged.
- The owner approved a Docker Desktop restart (it also restarted the local 3006 stack), and amd64 was restored.
- The full rehearsal r6 failed for this reason and is kept as a record.

## Paths

Docs: `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase07d1/`. Evidence:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/` (`player/`, `audio/`, `content/`, `ui/`,
`release/`, `final/`, `preview-db-backup/`).
