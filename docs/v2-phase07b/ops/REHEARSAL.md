# Phase 07-B ops: local rehearsal of B1 and B2 (2026-12-08)

## Rerun after the second review fixes (2026-12-08, commit `b39f7a5`, tree clean)

Receipt `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/rehearsal-20261208T112044Z/exit`:
`rehearsal exit=0 failed-steps at=2026-12-08T11:23:35Z steps=84` (84/84 PASS; `dbs-before.txt` = `dbs-after.txt`).
Checks `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/checks-b39f7a5/exit`: typecheck 0,
lint 0, unit 0 (73 files, 1664 tests), python 0 (43 tests, warnings as errors). New steps: an empty later snapshot in
a repository copy → `verify --snapshot all` reports `snapshot_corrupt` (exit 1), `backup` refuses `snapshot_corrupt`
(exit 3), the file is kept. Release-manifest hashes changed again only through `inputs.builder.commit` (october
`274dfde0…`, november `bb590c9d…`, december `3764f1f5…`, january `7a5da097…`); A/B builds identical. Crash
recovery, object-reuse checks, schema validation and `.corrupt-<name>` placement are covered by unit tests only.

## Rerun after the fresh-context review fixes (2026-12-08, commit `f7a11a5`, tree clean)

Receipt `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/rehearsal-20261208T110657Z/exit`:
`rehearsal exit=0 failed-steps at=2026-12-08T11:09:25Z steps=81` (81/81 PASS; `steps.tsv` in the same folder;
`dbs-before.txt` = `dbs-after.txt`). Checks receipt
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/checks-f7a11a5/exit`: typecheck 0, lint 0, unit 0
(73 files, 1663 tests), python 0 (30 tests, warnings as errors).

- B2: every month built twice, identical. `package.json` and `manifest.json` hashes are unchanged from the first run
  below; the `release-manifest.json` hashes changed (they now record `inputs.builder` and `inputs.firstRelease`):
  october `651df6ef…`, november `a3866263…`, december `3bfe3528…`, january `a4a6cc46…` (`reports/b2-hashes.tsv`).
  `inputs.builder` = `{commit: f7a11a5…, dirty: false}` checked. New refusals: `prior_required`,
  `first_release_conflict` (exit 1), usage exit 2. Load: 260 editions; republish of January = 57 unchanged, 0 published
  (now asserted by rehearse-load). media-history 260/260.
- B1-F: the owner-preview store now holds **6** roots (7182 files, 1,185,402,962 bytes; one more than the first run):
  backup, deep verify, restore with `--expect-snapshot-sha256`, `diff -r` identical, dump `cmp`-identical and mode
  0600, row counts identical, media-history 321/321 (6019 files). New refusals: `encryption_mode_required`,
  `db_dump_needs_encryption`, `repo_not_initialised` (and no repository created), forged snapshot
  `snapshot_invalid` with nothing written outside the target, `snapshot_sha256_mismatch`, `recipients_mismatch`;
  MH-2 refusals and corruption detection as before.
- B1-C: canonical store backup/restore, media-history 260/260; the historical root removed → unresolved, as before.

The dirty-builder refusal and the interrupted-run (M1) recovery are covered by unit tests, not by this rehearsal.

## First run (before the review fixes)

**Local only, fictional/local test data, disposable databases.** Nothing deployed, pushed, published or approved;
no production, VPS, bucket or real key. Self-review: no independent reviewer has checked it.

Run: `nohup docs/v2-phase07b/ops/scripts/rehearsal.sh /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/rehearsal-20261208T101328Z > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/rehearsal-20261208T101328Z.driver.log 2>&1 &`
at commit `1b22b01` (tree clean). Receipt `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/rehearsal-20261208T101328Z/exit`:
`rehearsal exit=0 failed-steps at=2026-12-08T10:15:46Z steps=67`. Per-step expected/actual exit codes:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/rehearsal-20261208T101328Z/steps.tsv` (67/67 PASS, including 14 steps whose expected result is a refusal or a detected fault); logs in
`logs/`, reports in `reports/`. Databases created and dropped: `teka_test_p07b_pkg_20261208t101328`,
`teka_test_p07b_r1f_20261208t101328`, `teka_test_p07b_r1c_20261208t101328`; `dbs-before.txt` = `dbs-after.txt`.
Inputs only read: month media roots in `teka_edu-evidence`, the owner-preview media store (cloned once), and
`teka_test_p06c_final` (pg_dump + one row-count query; the preview DB `teka_test_p07a_owner` was not touched).
The 12 GiB work directory was deleted at the end; backup repository metadata (config, indexes, snapshots), release
manifests and the ledger were kept in `reports/`. The ephemeral age identity and approver keys are in `private/` (0700).

## B2: package builder

Content commit `ed2f167` (Phase 07-A head), each month built twice into separate directories, `diff -r` identical:

| Month | Media root | Editions | release-manifest.json SHA-256 | package.json SHA-256 | manifest.json SHA-256 |
| --- | --- | --- | --- | --- | --- |
| october | `v2-october-2026/media-root-v1` | 66 | `c2110585fe063848778c41e2d10342a443775663735284dddf742b0f83cc9d54` | `7b2f10041a9b4e5cc9a8e4d36b698a4e0b066b12d7a9bc29d4a40d187e65a271` | `e0914d232a9a3aa4b51060a0e154e4c22f9f44b753292b0073afc8bfe130f6fc` |
| november | `v2-november-2026/media-root-v5` | 63 | `f8129bde36ea10700b5568122dd11065faf86faa9fed1105bd23dd8fec28b980` | `c321060a8cb3f07ecaa0bbc4d4f0f9a506d60623885c4668b6d6fce4c6da47b7` | `1378046a806ee697bbbd9ca84e89d45598cf674912bbb5df9c9d528bf619043c` |
| december | `v2-december-2026-r3/media-root` | 66 | `33fe5ba4bc8e8dcaaa2b858c5b8658f167b92a79bea7439d502bb33b2fd31716` | `b1be443a4d7a0f96502030d44fc9bf3033baedbe570d0cee1c0ea334d5b01220` | `8af44fb3d6407b4e0a287bf8688cb0e64e360379348fe625bb8604684419d547` |
| january | `v2-january-2027/media-root-v1` | 57 | `814248ca35f88430fd8c7ab48ef0e0c451c80ab6d34e21d24384693e6e2861b5` | `cb4db4df464c745b8ab1ae21f1f8877ce38013ca3c6dc9e90785ddaf60ac190c` | `e55e79be50cc57b30a7143b1a2fb7aae190b82a3a1d1740fdffb333cbd61399c` |

Build B gave exactly the same three hashes for every month (`reports/b2-hashes.tsv`).

Historical correction chain (the Phase 07-A November case, now in canonical form): November content of `62aeb72` on
`media-root-v1` (63 editions, package `8686b131…`, manifest `31e06e70…`), installed, ledger written; then November at
`ed2f167` on `media-root-v5` with that ledger and the store as prior manifests → **8 corrections (v2 superseding v1,
closed), 55 unchanged left out**, no media re-binding; built twice, identical (release manifest `40bcdd67…` in the run
with the prior store). These are exactly the 8 slots Phase 07-A identified.

Refusals on real data (all PASS): wrong media root (`pinning_failed`), existing output (`output_exists`), one flipped
byte in a built package (`verify` and `install` refuse), re-install of an identical package = `unchanged`.

Load into a disposable DB the way publication does (`reports/b2-load.json`): 28/28 migrations, curriculum, sealed
`canonical_rehearsal`, foundations `5385983b…` imported and calendar published, then `loadPackage` → signed local
approval → `withRehearsal(publishPackage)` against the read-only store for Nov-hist 63, Oct 66, Dec 66, Jan 57,
Nov correction 8 (8 supersede); republishing January = 57 unchanged. Final: 260 canonical editions, 252 visible,
8 superseded, 260 approvals over 5 manifests. `media-history-check --release-root`: **260/260 resolve, 5012 files
byte-verified.** Approvals were synthetic local rehearsal approvals, never owner approvals.

## B1: backup → verify → restore → resolve

**F: owner-preview store (5 historical roots Sep, Oct v1, Nov v5, Dec r3, Jan v1) + its source DB.**
Encrypted (age) backup of 5 directories, 6041 files, 998,436,843 bytes + pg_dump; required digests = the 5 served
manifests. Shallow and deep verify OK; restore into an empty directory OK; **`diff -r` source vs restore identical**,
tool `compare` OK, restored dump `cmp`-identical; pg_restore into a new DB, per-table row counts identical (91 tables);
`media-history-check --fixture-root <restore> --manifests <5>` on the restored DB: **321/321 editions resolve (147 with
learner rows), 6019 files verified.**
Detection: one altered media file + one deleted file in a restored copy → `compare` reports `file_altered` +
`file_missing` (exit 1) and media-history-check reports exactly the 2 affected editions (one with 2 learner
attempts) as `bytes_unverified` (exit 1). Repository copy with one altered and one missing object → `verify` reports
`object_altered` + `object_missing` (exit 1); restore from it exits 1. Restore into a non-empty target refused (3).
Second (recurring) run on the unchanged source: 0 new directories (incremental). MH-2: an old root deleted →
`manifest_root_deleted` (3); a file added to an old root → `manifest_root_changed` (3); nothing written.

**C: canonical release store + DB from B2** (approvals, 8 superseded editions on the historical manifest).
Encrypted backup of 5 directories, 5017 files, 842,075,007 bytes + dump; required digests = the 5 distinct
`edition_approval` digests. Deep verify OK; restore; `diff -r` identical; pg_restore into a new DB, row counts identical;
`media-history-check --release-root <restore>`: **260/260 resolve, including the 8 superseded editions on their own
manifest.** With the historical root removed from a restored copy: **63 unresolved** (`approved_manifest_not_served`):
the 8 superseded editions AND the 55 unchanged November editions still visible on that manifest. This is the concrete
reason a backup must contain every root, not only the newest.

## Findings

1. **Purpose seal after restore under another name:** the source reports `canonical_rehearsal`, the restored copy
   `closed` (`reports/b1c-purpose-class.txt`). The seal is bound to the database; a restore into a differently named
   database fails closed. Production recovery restores `teka_production` itself through `teka_db_recovery.py`
   (seal-aware); that path was not exercised here.
2. A month release manifest contains only the assets its lessons use (e.g. January 1138 of 1211 in the root), so ids
   re-bound inside a month root but unused by any published lesson never reach production.
3. Each package is a full copy of its media (≈190–210 MiB/month as WAV); five packages ≈ 0.84 GB.

## Not done

Production anything (install, timer, bucket copy, production backup or restore drill, owner signatures). No human
gate. No browser or app-server check of the restored store (resolution was checked with the app's own resolver code).
No independent review.
