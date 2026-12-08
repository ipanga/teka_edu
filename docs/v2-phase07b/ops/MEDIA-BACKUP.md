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
| `teka_media_backup.py backup` | refuses (exit 3, nothing written) when a directory recorded by an earlier snapshot is missing (`manifest_root_deleted`) or its files changed (`manifest_root_changed`), when a manifest does not hash to its directory name, when a media file does not hash to its name, or when a DB-approved digest is absent (`required_manifest_missing`) |
| `teka_media_backup.py compare` + `media-history-check.ts` | the release-checklist byte check (§ 5) |

## 3. The tool

`scripts/v2/media-backup/teka_media_backup.py`, Python 3 standard library (like `deploy/ovh/backup/*`), plus the `age`
binary when the repository is encrypted. Run with `python3 -I`.

Repository layout (append-only, content-addressed; safe to sync off-site without deletes):

```text
<repo>/config.json                    format, encryption "none" | "age", public age recipients (fixed at init)
<repo>/objects/<digest>.tar[.age]     one deterministic tar per manifest directory (sorted, mtime 0, uid 0, 0444), written once
<repo>/objects/file-<sha>.bin[.age]   top-level regular files of the root (fixture stores: manifests.txt)
<repo>/objects/db-<sha>.dump[.age]    the matching pg_dump -Fc, when given
<repo>/index/<digest>.json            integrity manifest: name, bytes, SHA-256 of every file + tar SHA-256 + object SHA-256
<repo>/snapshots/<UTC>.json           one run: every directory (historical included), root files, DB dump, required digests
```

| Command | What it does | Exit |
| --- | --- | --- |
| `backup --media-root R --repo P [--encrypt-to RECIPIENTS] [--db-dump F] [--required-digests F] [--label T]` | scans and hashes the whole root, applies the MH-2 checks, stores only new directories (incremental), writes a snapshot | 0, 3 refused |
| `verify --repo P [--snapshot N\|latest\|all]` | size + SHA-256 of every object and index of the snapshot (no key needed) | 0, 1 |
| `verify … --deep --identity KEY` | also decrypts and checks every file inside every object against the index | 0, 1 |
| `restore --repo P --snapshot N --target EMPTY [--identity KEY] [--db-out F]` | restores into a new or empty directory, verifies every file and manifest digest, makes it read-only (0444/0555) | 0, 1, 3 |
| `compare --repo P --snapshot N --tree DIR` | byte check of a live or restored tree: missing, altered and extra files | 0, 1 |

Unit tests (16, synthetic fictional stores, age tests with a disposable key):
`python3 -I -m unittest discover -s scripts/v2/media-backup/tests -v`.

## 4. Procedures

### 4.1 Recurring backup (proposed production schedule, not installed)

Order matters: **DB first, media second.** Publication refuses a digest that is not already in the store, and the store
never loses a directory (MH-2), so every digest referenced by a DB dump taken at 02:00 is in a media snapshot taken
after it.

1. 02:00 UTC: the shared `ovh-db-backup` dumps `teka_production` (after the owner applies
   `deploy/ovh/backup/teka_backup_include.py`, itself still "PREPARED, NOT AUTHORISED").
2. 02:30 UTC, WEB VPS, root, `systemd` timer (proposal in `systemd/`):
   `python3 -I teka_media_backup.py backup --media-root /srv/tootiye/production/media/v2-release --repo /srv/tootiye/backup/teka-v2-media --label daily`
   (repository initialised once with `--encrypt-to` = the same age recipient as the DB backups; the identity never
   lives on the VPS). Exit ≠ 0 fails the unit; the Better Stack heartbeat hook marks success only on exit 0.
3. After step 2: off-site copy of new repository files to the existing OVH bucket under a separate prefix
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

1. Pull the repository (or the needed objects + index + snapshot) from the bucket into a new directory.
2. `restore --repo REPO --snapshot <UTC>.json --target <new empty dir> --identity <key> --db-out <new file>`; exit 0
   required (every file re-hashed, every manifest digest checked; tree left read-only).
3. `compare --repo REPO --snapshot <UTC>.json --tree <restored dir>`; exit 0 required.
4. Database: restore the matching dump into a NEW database with the reviewed recovery tooling
   (`deploy/ovh/backup/teka_db_recovery.py` / `RECOVERY_RUNBOOK.md`); for a drill, a disposable `teka_test_*` database.
5. `media-history-check.ts --release-root <restored dir>` against the restored database: every edition ever published
   (visible, superseded, withdrawn) must resolve with every pinned file byte-verified; exit 0 required.
6. Only then point a server at the restored root (production: owner-authorized, through `teka-release.sh v2-enable`,
   which re-validates the root, § 1.5 of `docs/v2-phase05c/PRODUCTION-RUNBOOK.md`).

## 5. Release-checklist byte check (MH-2)

Before and after every publication, correction, activation, app/image rollback, host move or restore:

- [ ] `teka_media_backup.py compare --repo <repo> --snapshot latest --tree <TEKA_V2_RELEASE_MEDIA_ROOT>` → exit 0
      (no missing, altered or extra file in any historical root);
- [ ] a fresh `backup … --required-digests <approved digests>` → exit 0 (no root deleted or rewritten);
- [ ] `media-history-check.ts --release-root <root>` → exit 0 (every published edition resolves). Locally against a
      disposable copy today; a production read-only variant needs its own owner authorization and operator wrapper
      (`docs/v2-phase07a/MEDIA-HISTORY.md` § Strategy);
- [ ] no command in the change deletes, moves or rewrites anything under the media root.

## 6. What remains for production (owner-authorized steps, none done)

1. Decide the repository location on the WEB VPS and the bucket prefix; confirm the age recipient (same as DB backups or
   a dedicated one) and that the identity stays offline with the owner.
2. Install the tool (SHA-256 per commit) and the `systemd` service/timer; enable after review.
3. Apply the DB backup inclusion (`teka_backup_include.py apply`, its own authorization) so the 02:00 dump contains
   `teka_production`.
4. Off-site copy job (copy, no delete) and its heartbeat.
5. First production backup, then a restore drill on the owner's Mac (§ 4.3, disposable DB), recorded as gate G evidence.
6. Add the § 5 byte check to the production release record template.

## 7. Local rehearsal

See [REHEARSAL.md](REHEARSAL.md) (real run, receipts in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-ops/`).
