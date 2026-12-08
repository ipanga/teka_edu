# Phase 07-C: final product consolidation and audio acceptance preparation (2026-12-08)

**Technical verdict (Claude Code): PASS WITH BLOCKERS — stopped at the owner acceptance gate.** Local only: nothing
deployed, pushed, migrated in production, published for real or activated; V2 disabled in production; February 2027
paused; no VPS, Grafana or Better Stack change; the lesson audio library was not regenerated. Blockers are the human
gates (G4, G5a–g, G6 not before 2026-12-12 15:40 UTC, G9, G10, G11) and the owner decisions in
[`GUIDE-PROPRIETAIRE-07C.md`](GUIDE-PROPRIETAIRE-07C.md).

Branch `claude/v2-phase07c-final` in `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`; tested app 20be153;
QA in [`QA-QC.md`](QA-QC.md); debt in [`DEBT-REGISTER.md`](DEBT-REGISTER.md); reviews in
[`REVIEW-07B1-FIXES.md`](REVIEW-07B1-FIXES.md) and [`REVIEW-07C-STREAMS.md`](REVIEW-07C-STREAMS.md).

## Deliverables (§10 of the order)
1. **Stable family/child testing**: preview http://localhost:4500 rebuilt from 20be153; owner data and chosen day
   kept (Bisi's replay preserved, nothing reset); corrected activities playable on the listening page.
2. **Secure local Superadmin** ([`superadmin/README.md`](superadmin/README.md), migration 0030): 10 modules, read-only
   first, minimal child data, pagination, MFA + recent authentication, step-up and audit on writes, fixture-only gate
   (refused in production), staff-only navigation; media-rights review without any « rights cleared » value.
3. **Audio** ([`audio/`](audio/)): owner export imported by hash (0 mismatches), blind format test decoded,
   « plus de » [plys] candidate, 16 real animal candidates with licences + manual-download list and import script,
   recording list and consent template (no consent claimed), delivery tested in 4 engines, full PS/MS/GS activities
   page, sound registry fixed (TD-8). Listening page http://127.0.0.1:4397/ (start: `listening-start.path`).
4. **Security and regression** ([`security/README.md`](security/README.md), migration 0029): TD-19 root cause (test
   clock, not the app), staff-role revocation (sessions end at once, last Superadmin protected), restricted audit
   read, step-up + audit on pilot publication/correction/withdrawal, `edition_resumable` NULL without a request
   context; 07-B.1 memo defects found by review and fixed (one reproduced as an HTTP 500).
5. **Content and media inventory** ([`content/README.md`](content/README.md)): exact 2026-09-03 edition-2 sources
   (derived, byte-identical to the database), ps1202-3 correction as a new edition (local copy only, not approved),
   new class starts fresh (decision 6), 54 September files classified (none deleted).
6. **Release and backup candidate** ([`ops/README.md`](ops/README.md)): 0028 release pins, signed-operator procedure
   (each step needs the owner), production-shaped rehearsal with the exact V1 image, off-site copy tool + systemd
   units tested in a container lab (encryption, retention, alerts, heartbeat, tampering, interrupted copies, restore
   drill), OVHcloud assessment (reuse of the existing bucket: small cost, not zero), 512-manifest memory measured.
7. **Docs and debt**: this folder; `docs/PHASE_STATUS.md`, `PROJECT_CONTEXT.md`, `docs/DECISIONS.md` (owner decisions).
8. **Checkpoint and bundle**: tag `v2-phase07c-candidate`, bundle under
   `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c-checkpoint/`.
9. **Owner decisions**: [`GUIDE-PROPRIETAIRE-07C.md`](GUIDE-PROPRIETAIRE-07C.md) (French, real decisions only).

## Migrations (local fixture databases only, including the owner preview after a backup)
0029 (security) and 0030 (local Superadmin console), each with a guarded, rehearsed down script
(`security/rollback-0029.sql`, `superadmin/rollback-0030.sql`). Owner preview backup before them:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/preview-db-backup/`. Production: owner decision.
