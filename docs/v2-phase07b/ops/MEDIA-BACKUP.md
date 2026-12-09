# B1: V2 media root backup, verification and restore

Written 2026-12-08 by Claude Code, branch `claude/v2-phase07b-ops`. **Local only.** Nothing here was run against
production, the WEB or DB VPS, the OVH bucket or any production key. Every production step below needs the owner's
separate, explicit authorization (`docs/DEVELOPMENT_WORKFLOW.md` §0.5). Self-review: no independent reviewer has checked
this yet.

Closes the tooling half of architecture blocker B1 (`docs/v2-phase07a/ARCHITECTURE-REVIEW.md` §4) and of rollout gate G
(`docs/v2-phase05b/ops/apply-rollback.md` §0). The production half (installing, scheduling, off-site copy, first
production restore drill) is owner work, listed in § 6.

## 1. Why every manifest root, not only the current one

Each published edition records ONE media manifest digest (`teka_v2_release.edition_approval.media_manifest_sha256`) and
the app serves it only from `<TEKA_V2_RELEASE_MEDIA_ROOT>/<that digest>/`, re-hashing every file on every request.
Regenerated TTS or AI pictures are never byte-identical, so a lost or altered directory makes every edition pinned to it
unplayable (empty media in the player, 404/500 on the media route) and the children's history unreadable. Superseded
editions keep their own (older) manifest. A backup of "the current root" alone is therefore not a backup.

## 2. Rule MH-2 (permanent)

> **MH-2. The V2 media store is append-only. Never delete, rename, move, edit or overwrite a manifest root
> `<root>/<sha256>/` or any file in it, in any environment that has ever served it, and never "clean up" an old root
> after a correction or a new month. Every release (publication, correction, activation, app or image rollback, host
> move, restore) runs the byte check of § 5 and stops on any failure.**

Enforced by tooling, in order of defence:

| Where | Check |
| --- | --- |
| `publishPackage` / `verifyManifestStore` (release-lib) | a new manifest is refused unless every earlier approved digest is present in the read-only store (`manifest_would_orphan`) |
| package builder (`scripts/v2/package-builder`, B2) | an id@version already in an earlier manifest keeps its exact SHA-256 (`media_rebind`); `install` never overwrites an existing digest directory (`store_entry_conflict`) |
| `teka_media_backup.py backup` | refuses (exit 3, before anything is written; an uninitialised repository is not even created) when a directory recorded by an earlier snapshot is missing (`manifest_root_deleted`) or its files changed (`manifest_root_changed`), when a manifest does not hash to its directory name, when a media file does not hash to its name, when an asset listed in a manifest is absent (`manifest_asset_missing`), or when a DB-approved digest is absent (`required_manifest_missing`); a file changing while it is being copied is refused too (`source_changed_during_backup`, exit 3, after writing started: see § 3 exit codes) |
| `teka_media_backup.py compare` + `media-history-check.ts` | the release-checklist byte check (§ 5) |

## 3. The tool

`scripts/v2/media-backup/teka_media_backup.py`, Python 3 standard library (like `deploy/ovh/backup/*`), plus the `age`
binary when the repository is encrypted. Run with `python3 -I`.

Repository layout (append-only, content-addressed; safe to sync off-site without deletes):

```text
<repo>/config.json                    format, encryption "none" | "age", public age recipients (fixed at init)
<repo>/objects/<digest>.tar[.age]     one deterministic tar per manifest directory (sorted, mtime 0, uid 0, 0444), written once
<repo>/objects/file-<sha>.bin[.age]   top-level regular files of the root (fixture stores: manifests.txt)
<repo>/objects/db-<sha>.dump.age      the matching pg_dump -Fc, when given (encrypted repositories only)
<repo>/orphans/                       objects of an interrupted run that could not be re-verified (moved there, never deleted)
<repo>/index/<digest>.json            integrity manifest: name, bytes, SHA-256 of every file + tar SHA-256 + object SHA-256
<repo>/snapshots/<UTC>.json           one run: every directory (historical included), root files, DB dump, required digests
```

| Command | What it does | Exit |
| --- | --- | --- |
| `backup --media-root R --repo P (--encrypt-to RECIPIENTS \| --plaintext) [--db-dump F] [--required-digests F] [--label T] [--identity KEY]` | scans and hashes the whole root (ignoring and reporting `.partial-*` install staging entries), applies the MH-2 checks, stores only new directories (incremental), writes a snapshot and prints its SHA-256 | 0, 2, 3, 4 |
| `verify --repo P [--snapshot N\|latest\|all] [--expect-snapshot-sha256 H]` | size + SHA-256 of every object and index of the snapshot (no key needed) | 0, 1, 3 |
| `verify … --deep --identity KEY` | also decrypts and checks every file inside every object against the index | 0, 1, 3 |
| `restore --repo P --snapshot N --target EMPTY [--identity KEY] [--db-out NEW] [--expect-snapshot-sha256 H]` | restores into a new or empty directory, verifies every file and manifest digest, makes it read-only (0444/0555); a directory failing verification is left as `.corrupt-<digest>`, never under its digest name; the DB dump is written 0600 | 0, 1, 3 |
| `compare --repo P --snapshot N --tree DIR [--expect-snapshot-sha256 H]` | byte check of a live or restored tree: missing, altered and extra files | 0, 1, 3 |
| `check-repo --repo P [--require-encrypted]` | the repository exists (and is age-encrypted): `ExecStartPre` of the scheduled unit | 0, 3 |

Exit codes: 0 ok; 1 integrity problem found (listed in the JSON); 2 usage (including a missing `--identity` for an
encrypted repository, checked before anything is created, and a `--stamp` that is not ASCII `YYYYMMDDTHHMMSSZ`);
3 refused (`code` in the JSON); 4 I/O failure (`io_failed`, `encrypt_failed`, `not_a_regular_file`), interruption by
SIGTERM/SIGINT (`interrupted`, after every cleanup ran) or any unexpected error (`unexpected_error` with the exception
type only, never a traceback). Every outcome is one JSON line on stdout.

Crash safety (second review, MAJOR-A). `config.json`, every index and every snapshot are written to `tmp/`, fsynced,
then hard-linked to their final name and the directory fsynced: a kill or power loss never leaves an empty or partial
file under a final name (stray temp files are swept by the next backup). Files damaged anyway (older versions, disk,
operator) are never deleted and never crash the tool: an empty or unparseable `config.json` → `repo_config_corrupt`
(3); a snapshot → `snapshot_corrupt` (3 for backup/restore/compare/verify of that snapshot; a reported problem, exit 1,
for `verify --snapshot all`); an index that is empty or fails the schema → moved to `orphans/index-<digest>…` by the
next backup and rebuilt (`orphanedIndexes` in the output), `index_invalid` (exit 1) on verify/restore/compare.
Existing root-file and DB objects are reused only after a check (plaintext: SHA-256; encrypted: plaintext SHA-256 with
`--identity`, else age header and size), otherwise moved to `orphans/` and stored again. Snapshots and indexes are
validated against their full schema (`snapshot_invalid`, `index_invalid`); restore removes its `.partial-*` directory on
any failure, and a root file or DB dump failing its hash is left as `.corrupt-<name>`, never under its final name. Refusals of § 2 and every argument/mode refusal happen before any write. A
failure after writing started (exit 3 `source_changed_during_backup`, or exit 4) writes no snapshot; it can leave
complete objects or indexes of that run, which the next run reuses (index present) or, for an object without index,
adopts after a full content check (plaintext repository, or `--identity` given) or moves to `orphans/` and stores again.

Repository mode is fixed at the first run and never implicit:

- the first `backup` needs `--encrypt-to RECIPIENTS` (production) or an explicit `--plaintext` (tests, fixtures)
  (`encryption_mode_required`);
- `--db-dump` is refused for a plaintext repository (`db_dump_needs_encryption`);
- `--encrypt-to` with recipients other than `config.json`'s, or the other mode, is refused (`recipients_mismatch`,
  `encryption_mode_mismatch`); the scheduled unit passes `--encrypt-to` on every run so a drifted recipients file
  fails loudly.

Integrity and authenticity. Every name a snapshot can make the tool read or write (directory digests, object names, root
file names, DB object) is validated before use (`snapshot_invalid`), each index is checked against the snapshot's
`indexSha256` (`index_altered`), and every output file is created with `O_CREAT|O_EXCL|O_NOFOLLOW`. **age gives
confidentiality, not authenticity**: anyone who can write to the repository or the bucket can replace a snapshot and its
objects with a self-consistent forgery encrypted to the public recipient. Therefore record the `snapshotSha256` printed
by every backup **out of band** (Better Stack heartbeat message body or the production release record, which the
repository writer cannot edit) and pass it as `--expect-snapshot-sha256` to `restore` (and `verify`/`compare`) before
trusting a snapshot; the run refuses with `snapshot_sha256_mismatch` otherwise.

Unit tests (68: 43 + 20 third-review regressions in `tests/test_review3.py` + 5 in `tests/test_review4.py`; synthetic fictional stores, age tests
with a disposable key), warnings as errors:
`python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -v`. Kill-point sweep (forked child killed at
every mutating call, then rerun + verify --deep + restore + compare):
`python3 -I scripts/v2/media-backup/tests/kill_sweep.py <new work dir> <result json>`.

### 3.1 Third review (2026-12-08) behaviour

Findings and fixes: `docs/v2-phase07b1/ops/README.md` § 8.

- **The plaintext DB dump never touches the repository disk (M-1).**
  - `backup --db-dump` streams the dump through `age`'s stdin while hashing it. Only ciphertext lands in `tmp/`. The
    source is hashed again afterwards, and a dump still being written is refused (`source_changed_during_backup`).
  - `verify --deep` decrypts every object to a pipe and hashes the stream; it writes nothing.
  - `restore --db-out` decrypts to a pipe into a 0600 `.partial-<name>` next to `--db-out`. That file is removed on
    any error or signal.
  - `age` always runs in its own session and is killed when the run ends for any reason. SIGTERM and SIGINT raise
    inside the tool, so the cleanups run.
  - umask 077 for the whole run.
- **Every command sweeps `tmp/` under the lock.** The sweep runs when the command can hold the lock exclusively.
- **Repositories that are copies, or read only (review 4, B-1 and B-3).**
  - Readers (`verify`, `restore`, `compare`, `check-repo`) accept a repository without `tmp/` or `orphans/`. That is
    exactly the off-site copy set below. `backup` recreates both directories with mode 0700.
  - When readers cannot write the repository, they open an existing `.lock` read-only and lock it shared. With no
    `.lock`, they run unlocked. They never sweep in either case, and they report this in `warnings`
    (`read_only_repository_not_swept`, `read_only_repository_unlocked`).
  - `verify` and `restore` write nothing in the repository.
- **Off-site copy:** `tmp/` and `.lock` are local working files. **Exclude them from the off-site copy** (copy only
  `config.json`, `objects/`, `index/`, `snapshots/`, `orphans/`).
- **Metadata cannot hang or exhaust the tool (M-2).**
  - `config.json`, every index and every snapshot are opened `O_NOFOLLOW|O_NONBLOCK`, `fstat`-checked (regular file),
    and read with a size cap (64 KiB / 16 MiB / 64 MiB).
  - A FIFO, a symlink, a device or an oversized file is reported as corrupt or invalid (`repo_config_corrupt`,
    `snapshot_corrupt`, `index_invalid`; a backup moves such an index to `orphans/`).
  - Hashing refuses anything that is not a regular file.
- **Malformed metadata (MINOR-1).**
  - Too deeply nested JSON is reported as corrupt, not as a crash.
  - `config.json` must have exactly `format`, `encryption` and `recipients`. A plaintext repository has no recipients;
    an age repository has valid, distinct ones.
  - Snapshot entries are validated against their exact key sets, and their fields can never override the tool's own.
- **Names (MINOR-2).**
  - Every pattern is ASCII-only `fullmatch`: no Unicode digits, no trailing newline.
  - A `--stamp` that is not newer than the latest snapshot is refused (`stamp_not_newer`), so "latest" is always the
    newest run. A clock going backwards fails the run loudly.
  - A `--stamp` more than 5 minutes ahead of this host's clock is refused before anything is written
    (`stamp_in_future`, review 4 B-2). A stamp that is not a real date is a usage error.
  - **Recovery from a snapshot in the future.** This happens when a host clock once jumped ahead and every later run
    says `stamp_not_newer: latest is <future>.json`.
    1. Confirm that snapshot with `verify --snapshot <future>.json`. Its objects and indexes are shared, and nothing
       is lost.
    2. Record its `snapshotSha256` out of band.
    3. Move that one file from `snapshots/` to `orphans/snapshot-<name>` as the repository owner. Never delete it.
    4. Run the backup again; it writes a correctly dated snapshot of the same content.
- **Ownership (review 4, B-4).** Every command checks that the repository directories belong to the running user.
  On the VPS, run `verify`, `restore`, `compare` and `check-repo` as the repository owner
  (`sudo -u teka-media-backup …`). On the owner's Mac, run them on the copy pulled from the bucket; the owner's
  account owns that copy.
- **`check-repo` (review 4, B-6).** It reads and validates every snapshot like `verify --snapshot all`. A FIFO,
  symlink, oversized, unparseable or invalid snapshot fails it (`snapshot_corrupt` / `snapshot_invalid`, exit 3), so
  the scheduled unit's `ExecStartPre` catches it before a backup.
- **Repository layout (MINOR-3).**
  - The repository, `objects/`, `index/`, `snapshots/`, `tmp/` and `orphans/` must be real directories owned by the
    running user (`repo_layout_invalid`). A symlinked `tmp/` can no longer redirect the sweep.
  - Production runs as the dedicated user that owns the repository.
- **Locking (MINOR-4).**
  - `backup` holds `.lock` exclusively.
  - `verify`, `restore`, `compare` and `check-repo` share it, so several readers can run at once but never during a
    backup. A reader waits up to 2 s for another reader's brief exclusive sweep.
  - Either way the refusal is `repo_locked`, exit 3.
- **First-run init is atomic (MINOR-5).** The skeleton and `config.json` are built in a sibling `.<repo>.init-*`
  directory, then renamed onto the repository path. A kill leaves only that staging directory, which the next first
  run removes.
- **Restore output (MINOR-6).** The following are refused before anything is written:
  - `--db-out` inside the target (`db_out_in_target`) or inside the repository (`db_out_in_repo`);
  - a missing `--db-out` directory (`db_out_dir_missing`).

  Making the tree read-only only removes write bits (a 0600 file stays owner-only). Restored media are written
  0644/0755 explicitly, then 0444/0555.
- **Case collisions (MINOR-8).** Names equal ignoring case are refused in the source (`case_collision`) and in a
  snapshot (`snapshot_invalid`). Every `.partial-*` is unlinked on any error.
- **systemd (M-2, MINOR-7).** The proposal in `systemd/`:
  - runs as the dedicated `teka-media-backup` user, without network;
  - hardening: `CapabilityBoundingSet=` empty, `SystemCallFilter=@system-service`, `ProtectHome`, `PrivateDevices`,
    `ProtectKernel*`, `LockPersonality`, `MemoryDenyWriteExecute`, `RestrictAddressFamilies=AF_UNIX`;
  - `TimeoutStartSec=6h`;
  - `OnFailure=teka-v2-media-backup-alert.service`;
  - `OnSuccess=teka-v2-media-backup-heartbeat.service`. The heartbeat runs only after backup and verify succeeded, and
    carries the `snapshotSha256`. Both notifiers take their URL from a systemd credential (`notify.sh`).

  Not verified on a Linux host: run `systemd-analyze verify` and `systemd-analyze security` before installing.

## 4. Procedures

### 4.1 Recurring backup (proposed production schedule, not installed)

Order matters: **DB first, media second.** Publication refuses a digest that is not already in the store, and the store
never loses a directory (MH-2), so every digest referenced by a DB dump taken at 02:00 is in a media snapshot taken
after it.

1. 02:00 UTC: the shared `ovh-db-backup` dumps `teka_production` (after the owner applies
   `deploy/ovh/backup/teka_backup_include.py`, itself still "PREPARED, NOT AUTHORISED").
2. 02:30 UTC, WEB VPS, dedicated user `teka-media-backup` (review 3), `systemd` timer. Phase 08 correction: the repository
   path is the 07-C one, `/srv/tootiye/backup/teka-media-backup/teka-v2-media` (the tested units are
   `docs/v2-phase07c/ops/systemd/`; the older `systemd/` proposal in this folder named `/srv/tootiye/backup/teka-v2-media`
   and is superseded):
   `ExecStartPre= check-repo --repo /srv/tootiye/backup/teka-media-backup/teka-v2-media --require-encrypted` (the timer never creates a
   repository), then
   `python3 -I teka_media_backup.py backup --media-root /srv/tootiye/production/media/v2-release --repo /srv/tootiye/backup/teka-media-backup/teka-v2-media --label daily --encrypt-to /etc/teka-edu-ops/media-backup-recipients.txt`
   (repository initialised once by the owner with `--encrypt-to` = the same age recipient as the DB backups; the
   identity never lives on the VPS). Exit ≠ 0 fails the unit; the Better Stack heartbeat hook marks success only on
   exit 0 and carries the printed `snapshotSha256` (out-of-band record, § 3).
3. After step 2: off-site copy of new repository files (never `tmp/` or `.lock`) to the existing OVH bucket under a separate prefix
   (e.g. `media/teka-v2/`), **copy only, never sync-with-delete**; object lock / retention as decided for the DB prefix.
4. **After every publication or correction** (not only daily): run step 2 with
   `--required-digests <file>` holding the exact `manifestDigests` list of the signed production approval
   (`release-lib productionApproval`); the run refuses if any approved digest is not in the store.

Retention: media objects and indexes are kept for as long as any retained DB dump or the live database can reference
them, i.e. **never pruned during the pilot year** (≈ 2–2.5 GiB/year as WAV; see architecture review X8/M2). Snapshot
files are tiny and can follow the DB retention (35 days proposed) once a monthly snapshot is kept indefinitely.

### 4.2 Verification

- Daily on the VPS: `verify --repo … --snapshot latest` (no key).
- Monthly and before activation, on the owner's Mac with the identity: `verify --deep --identity …` on a copy pulled
  from the bucket.

### 4.3 Restore into an empty location

1. Pull the repository (or the needed objects + index + snapshot) from the bucket into a new directory. The copy
   has no `tmp/` and no `.lock`, which is expected. On the VPS, run steps 2 and 3 as the repository owner
   (`sudo -u teka-media-backup`).
2. `restore --repo REPO --snapshot <UTC>.json --target <new empty dir> --identity <key> --db-out <new file>
   --expect-snapshot-sha256 <hash recorded out of band for that snapshot>`; exit 0 required (every file re-hashed,
   every manifest digest checked; tree left read-only; dump 0600). Any `.corrupt-<digest>` directory means exit 1:
   do not use the tree.
3. `compare --repo REPO --snapshot <UTC>.json --tree <restored dir> --expect-snapshot-sha256 <same>`; exit 0 required.
4. Database: restore the matching dump into a NEW database with the reviewed recovery tooling
   (`deploy/ovh/backup/teka_db_recovery.py` / `RECOVERY_RUNBOOK.md`); for a drill, a disposable `teka_test_*` database.
5. `media-history-check.ts --release-root <restored dir>` against the restored database: every edition ever published
   (visible, superseded, withdrawn) must resolve with every pinned file byte-verified; exit 0 required.
6. Only then point a server at the restored root (production: owner-authorized, through `teka-release.sh v2-enable`,
   which re-validates the root, § 1.5 of `docs/v2-phase05c/PRODUCTION-RUNBOOK.md`).

## 5. Release-checklist byte check (MH-2)

For every publication, correction, activation, app/image rollback, host move or restore, in this order:

Before the change:

1. [ ] `teka_media_backup.py compare --repo <repo> --snapshot latest --tree <TEKA_V2_RELEASE_MEDIA_ROOT>
       --expect-snapshot-sha256 <recorded>` → exit 0 (no missing, altered or extra file in any historical root, against
       the last snapshot, before anything new is added);
2. [ ] `media-history-check.ts --release-root <root>` → exit 0 (every edition published so far resolves). Locally
       against a disposable copy today; a production read-only variant needs its own owner authorization and operator
       wrapper (`docs/v2-phase07a/MEDIA-HISTORY.md` § Strategy);
3. [ ] no command in the change deletes, moves or rewrites anything under the media root.

After the new manifest directory is installed (and, for a publication, after the publish run):

4. [ ] `backup … --encrypt-to <recipients> --required-digests <approved digests>` → exit 0 (the new directory is
       stored; no root deleted or rewritten; every approved digest present); record the printed `snapshotSha256`;
5. [ ] `media-history-check.ts --release-root <root>` → exit 0 (the new editions resolve too);
6. [ ] `compare --repo <repo> --snapshot latest --tree <root> --expect-snapshot-sha256 <from step 4>` → exit 0.

## 6. What remains for production (owner-authorized steps, none done)

1. Decide the repository location on the WEB VPS and the bucket prefix; confirm the age recipient (same as DB backups or
   a dedicated one) and that the identity stays offline with the owner.
2. Install the tool (SHA-256 per commit) and the `systemd` service/timer; enable after review.
3. Apply the DB backup inclusion (`teka_backup_include.py apply`, its own authorization) so the 02:00 dump contains
   `teka_production`.
4. Off-site copy job (copy, no delete; exclude `tmp/` and `.lock`) and its heartbeat.
5. First production backup, then a restore drill on the owner's Mac (§ 4.3, disposable DB), recorded as gate G evidence.
6. Add the § 5 byte check to the production release record template.

## 7. Local rehearsal

See [REHEARSAL.md](REHEARSAL.md) (real run, receipts in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/`).
