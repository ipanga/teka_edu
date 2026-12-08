# Phase 07-B.1: owner review support and technical consolidation (2026-12-08)

Status: **stopped at the owner acceptance gate.** This is not application acceptance, audio acceptance or production
authorization. February 2027 not started; no bulk audio regeneration; nothing pushed, deployed, migrated in
production, published or activated; VPS and monitoring untouched. G4, G5a–g, G6, G9, G10, G11 remain open.

Branch `claude/v2-phase07b1-consolidation` (local), worktree `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`,
from `v2-phase07b-candidate` (07dcf15). Merged streams: `claude/v2-p07b1-admin`, `-audio`, `-enrollment`, `-media`,
`-qa`, `-ops`. Candidate tag: `v2-phase07b1-candidate`. Verdict and evidence: [`QA-QC.md`](QA-QC.md).

## Deliverables (order § 10)

| # | Deliverable | Where |
|---|---|---|
| 1 | Stable preview | http://localhost:4500 · http://localhost:4500/__test (day 2026-10-14) · http://127.0.0.1:4397/ — restart after a reboot: `/Users/Apple/Desktop/Démarrer Teka (test).command` (durable database in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/pgdata`). Fictional caregiver `aidant.exemple@exemple.test` tested end to end ([`CAREGIVER.md`](CAREGIVER.md)). French guide: [`GUIDE-PROPRIETAIRE-07B1.md`](GUIDE-PROPRIETAIRE-07B1.md) |
| 2 | Corrected audio proof of concept | [`audio/README.md`](audio/README.md): your 07-B export imported (sha256 verified, 0 hash mismatches), every issue mapped ([`audio/ISSUE-FIX-TABLE.md`](audio/ISSUE-FIX-TABLE.md)), your 2026-12-08 decisions applied ([`audio/DECISIONS-LEDGER.md`](audio/DECISIONS-LEDGER.md)), new review page with original vs corrected, transcript, issue, accept/reject/regenerate, comments, filters, export/import, PS/MS/GS previews. Reconciliation of « 4,499 unchanged » + 2 January clips: [`audio/RECONCILIATION.md`](audio/RECONCILIATION.md). Recording needs: [`audio/RECORDING-REQUIREMENTS.md`](audio/RECORDING-REQUIREMENTS.md). Free sources and licences: [`audio/SOURCES-AND-LICENSES.md`](audio/SOURCES-AND-LICENSES.md) (candidates only; availability is not rights clearance). No lesson audio regenerated |
| 3 | Production-representative visual preview | [`identity/README.md`](identity/README.md): the whole-site Oka look is now an explicit setting `TEKA_V2_SITE_IDENTITY=oka` (set in the preview; unset = V1 look for V1 households). Brave pass at 390/820/1440 px: 0 page errors, 0 CSP violations, no overflow |
| 4 | Debt register | [`DEBT-REGISTER.md`](DEBT-REGISTER.md) |
| 5 | Backup review | [`ops/REVIEW-3-BACKUP.md`](ops/REVIEW-3-BACKUP.md) (third review, no blocker) → fixes + fourth check (3 regressions of the fixes found and fixed with fail-before tests), [`ops/README.md`](ops/README.md) §8 |
| 6 | Regression and performance evidence | [`QA-QC.md`](QA-QC.md), [`qa/README.md`](qa/README.md) |
| 7 | Updated docs | this folder; `docs/DECISIONS.md` (2026-12-08 rows); `TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md` (binding pronunciation decisions); `docs/PHASE_STATUS.md` |
| 8 | Local Git checkpoint and verified backup | tag `v2-phase07b1-candidate`; bundle in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1-checkpoint/` (see QA-QC) |
| 9 | Owner decisions | below |

## What changed (summary)

- **Owner decisions recorded** (§1): phoneme-based phonological awareness (CH = /ʃ/, S = sustained /s/, « Chut ! » =
  /ʃyt/; letter names only when teaching letter names); affirmative quantity « le plus de … » = /plys/ in context
  only; voice B provisional; V1 minor corrections accepted.
- **TD-1/3/6** ([`enrollment/README.md`](enrollment/README.md), review [`enrollment/REVIEW-0028.md`](enrollment/REVIEW-0028.md)):
  one canonical class on every screen; no « Reprendre » on a closed edition (migration **0028**, prepared; applied
  only to local fixture databases including the owner preview, after a backup
  `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/preview-db-backup/`); « Classes précédentes »
  history; nothing deleted.
- **TD-2/TD-4** ([`media/README.md`](media/README.md)): media resolution no longer depends on manifest order; store
  ceiling 512 with measured costs; fresh-context review fixes (entry agreement, disputed-ref reporting, bounded
  approval reads, duplicate JSON keys refused).
- **TD-5**: format evaluation only ([`audio/FORMAT-EVALUATION.md`](audio/FORMAT-EVALUATION.md)); recommendation after
  your blind listening test.
- **Admin/editorial** ([`admin/README.md`](admin/README.md)): gap matrix; read-only editorial journal and richer
  programme dashboard, no new privilege.
- **Ops** ([`ops/README.md`](ops/README.md)): September in the package builder, database-derived release inventory,
  idempotent publication replay (83/83), safer package writes, backup tool hardened.
- **QA** ([`qa/README.md`](qa/README.md)): permanent family regression suite (TD-15), all 318 lessons played, the 28
  skipped integration tests run in their own environments, TD-14 measured and reduced.
- **Found and fixed during consolidation**: « J'ai fini » unclickable under a resting pointer (5/318 lessons);
  progression bars always full (CSP blocked an inline style, since 07-B); Oka sidebar band on phones (07-B.1
  regression); canonical-class lookups repeated per page (V1 pages).

## Decisions for the owner

Audio
1. Record « Valery »? If yes: a written release for an adult's voice, and the recording list in
   `audio/RECORDING-REQUIREMENTS.md`.
2. Are the synthetic sustained sounds [s:], [ʃ:], [m:] acceptable as placeholders until recordings exist?
3. Which real-sound candidates to keep (5 Wikimedia files: goat PD, 2 dogs CC BY-SA 3.0, 2 birds CC0 / CC BY-SA 4.0;
   no snake). Pixabay refuses automated downloads: a manual download by you is needed for snake/goat if wanted.
4. I-PS-INTRO rhythm: variant A or B on the listening page.
5. Blind format test (Opus 32 kbps vs MP3 64 kbps vs WAV) with an educator on a phone, before TD-5 is decided.
6. Should the daily screen also say « déjà fait » for a game done in an earlier class (today it starts fresh; the
   earlier record is under « Classes précédentes »)?

Administration and release
7. Open `/admin` (a security gate) and for which first read-only views.
8. A staff role-revocation tool; staff read of `audit_event`; step-up + audit for V2 pilot publish/withdraw.
9. Media rights/review UI (tied to G4). Staff-only accounts currently see the family navigation on « Mon compte ».
10. `TEKA_V2_SITE_IDENTITY=oka` in any release deployment (separate authorization).
11. Migration 0028: adopt it, and when it may be applied beyond local clones; optional hardening (answer NULL without a
    user context).
12. Media store ceiling 512 and production approval files up to 64 KiB; later one store per school year.
13. The 3 baseline lessons of 2026-09-03 (v2 in the preview) have no source in Git: commit v2 sources or accept v1.
14. Backup production steps: dedicated `teka-media-backup` user, repository ownership, alert/heartbeat URLs; off-site
    copy job still to write.

Content and data
15. PS 2026-12-02 activity ps1202-3: the intro speaks of bananas and cups under the title « Une feuille pour chaque
    tortue » (flag for educator review; not changed).
16. A Bisi replay of the 14 October game was started during the caregiver test (fictional data; kept, not reverted).
17. 54 September registry files are referenced by no manifest (not investigated).
