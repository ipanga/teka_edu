# Phase 07-B ops: production blockers B1 and B2 (local tooling and rehearsal)

2026-12-08, Claude Code, branch `claude/v2-phase07b-ops` (from `ed2f167`). Local only; nothing deployed, pushed,
published or approved. Self-review only.

| Item | Document | Tool | State |
| --- | --- | --- | --- |
| B1 media root backup + restore (and rule MH-2) | [MEDIA-BACKUP.md](MEDIA-BACKUP.md) | `scripts/v2/media-backup/teka_media_backup.py` | tool + 43 tests (two review rounds 2026-12-08); local encrypted backup/restore rehearsal; production not done |
| B2 canonical package builder | [PACKAGE-BUILDER.md](PACKAGE-BUILDER.md) | `scripts/v2/package-builder/{lib,cli,rehearse-load}.ts` | tool + 17 tests (two review rounds 2026-12-08); Oct–Jan reproducible; loaded into a disposable DB; nothing published |
| Rehearsal results | [REHEARSAL.md](REHEARSAL.md) | `scripts/rehearsal.sh`, `scripts/checks.sh` | first run 67/67 PASS; rerun after review fixes: see REHEARSAL.md |
| Recurring schedule (proposal, not installed) | [MEDIA-BACKUP.md § 4.1](MEDIA-BACKUP.md) | `systemd/teka-v2-media-backup.{service,timer}` | proposal |

MH-2 pointers were added to `docs/v2-phase05c/PRODUCTION-RUNBOOK.md` § 1.5 and gate G of
`docs/v2-phase05b/ops/apply-rollback.md`.

## Fresh-context review 2026-12-08: fixes and known limits

A fresh-context reviewer session checked the B1/B2 tools. Fixed, each with a regression test that failed on the
pre-fix code (record: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/review-fixes-before/`):
M1 (object without index after an interrupted run), M2 (forged snapshot names, index hash, exclusive no-follow
outputs, out-of-band snapshot SHA-256), M3 (no implicit plaintext repository, DB dump only encrypted, recipients fixed,
`check-repo` as `ExecStartPre`), M4 (builder commit and dirty flag recorded, dirty builder refused, `core.autocrlf=false`)
and minors 1–8, 10, 11 (details in MEDIA-BACKUP.md § 3 and PACKAGE-BUILDER.md § 1–2).

Known limits (documented, no code change):

- **Review 9: the ledger is not tied to real publication.** `ledger` is an operator file and can be run on a package
  that was never published; nothing compares it with `teka_v2_pilot.lesson_edition`. A correction build with such a
  ledger silently leaves out "unchanged" lessons that were never published, and a ledger lesson missing from the month
  is ignored. Before production: derive the ledger from the operator receipt or a DB export, or check it against the
  database before publishing.
- **Review 12: package write durability.** No fsync of the written package; a leftover `<out>.partial-<pid>` with the
  same PID fails with EEXIST; `renameSync` could replace an empty directory created at `<out>` after the existence
  check. "Byte-identical" covers bytes, not file modes (umask).
- **Review notes.** (a) The load rehearsal uses `withRehearsal(publishPackage)` with a synthetic approval: it does not
  exercise `productionApproval`, `scripts/operator/v2-release.ts` or `teka-dbops.sh`. (b) The daily systemd snapshot
  binds neither a DB dump nor the approved digests; that rests on the manual § 4.1 step 4 of MEDIA-BACKUP.md. (c) MH-2
  compares against the newest snapshot only (ordered by name); a clock moved backwards, a forced `--stamp` or a
  deleted snapshot file goes unnoticed. (d) `rehearsal.sh` passes database URLs on the command line; if the admin URL
  holds a password it is visible in the local process list. (e) The legacy flat store layout (manifest at the store
  root, allowed by release-lib) is not handled: root WAVs over 4 MiB fail closed and MH-2 does not cover root files.
- **Second review (2026-12-08), documented limits:**
  (a) `.partial-*` entries of the media root are ignored, and the scheduled unit passes no `--required-digests`: a
  directory still in `.partial-*` (an interrupted install) is not backed up and nothing in the daily run notices that an
  approved digest is missing; only the post-publication run with `--required-digests` (MEDIA-BACKUP.md § 4.1 step 4)
  catches it.
  (b) The builder's `--first-release` is not checked against `--ledger`: a first-release build with a non-empty ledger,
  or a first release for a month that was in fact released, is accepted; `publishPackage` still refuses pin rewrites.
  (c) The dirty-builder check uses `git status`, which ignores gitignored files: a modified `node_modules` (or any
  other ignored file the builder loads) is not detected; only `package-lock.json` is pinned by the recorded commit.
  (d) Git attributes: `-c core.autocrlf=false -c core.attributesFile=/dev/null` and a refusal of a non-empty
  `info/attributes` are in place (tested); in-tree `.gitattributes` of the content commit (and any filter drivers or
  `export-subst`/`export-ignore` they name, with drivers taken from the local Git config) still apply. They are part
  of the reviewed commit, but a filter driver's behaviour comes from configuration outside it.
  (e) Without `--identity` (the VPS), an existing encrypted object is reused after an age-header and size check
  only; a truncated-but-non-empty encrypted object is found by `verify --deep` (monthly, owner's Mac), not by backup.
  (f) An index rebuilt after being orphaned (MAJOR-A) is rebuilt from the current scan; for a directory already in a
  snapshot, the MH-2 "files changed" check then rests on the object comparison (plaintext repository or
  `--identity`), not on the lost index.
- Snapshots are not signed. age gives confidentiality, not authenticity; integrity against a repository writer rests on
  the out-of-band `snapshotSha256` record (MEDIA-BACKUP.md § 3). Nothing yet writes that record in production (the
  heartbeat body and release-record field are proposals).
- Adopting an orphaned encrypted object needs `--identity`; the VPS has no identity, so on the host an interrupted run's
  encrypted objects go to `orphans/` and are stored again (repository grows by at most one copy per interruption;
  `orphans/` is never pruned automatically).
- `source_changed_during_backup` detects a file changing between scan and copy; it does not freeze the store. The
  store is append-only by rule (MH-2), so the backup should run outside an install window; `.partial-*` entries of an
  install in progress are skipped and reported.
- Builder provenance records the builder commit, not the installed `node_modules`; dependency drift is covered only by
  `package-lock.json` being part of that commit.
- The dirty-builder refusal is tested with a temporary Git repository in the unit tests; the rehearsal runs from a
  clean checkout and checks that `dirty: false` and the commit are recorded, but it does not dirty the checkout.
