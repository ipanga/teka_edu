# Phase 07-B ops: production blockers B1 and B2 (local tooling and rehearsal)

2026-12-08, Claude Code, branch `claude/v2-phase07b-ops` (from `ed2f167`). Local only; nothing deployed, pushed,
published or approved. Self-review only.

| Item | Document | Tool | State |
| --- | --- | --- | --- |
| B1 media root backup + restore (and rule MH-2) | [MEDIA-BACKUP.md](MEDIA-BACKUP.md) | `scripts/v2/media-backup/teka_media_backup.py` | tool + 16 tests; local encrypted backup/restore rehearsal passed; production not done |
| B2 canonical package builder | [PACKAGE-BUILDER.md](PACKAGE-BUILDER.md) | `scripts/v2/package-builder/{lib,cli,rehearse-load}.ts` | tool + 12 tests; Oct–Jan reproducible; loaded into a disposable DB; nothing published |
| Rehearsal results | [REHEARSAL.md](REHEARSAL.md) | `scripts/rehearsal.sh`, `scripts/checks.sh` | 67/67 steps PASS |
| Recurring schedule (proposal, not installed) | [MEDIA-BACKUP.md § 4.1](MEDIA-BACKUP.md) | `systemd/teka-v2-media-backup.{service,timer}` | proposal |

MH-2 pointers were added to `docs/v2-phase05c/PRODUCTION-RUNBOOK.md` § 1.5 and gate G of
`docs/v2-phase05b/ops/apply-rollback.md`.
