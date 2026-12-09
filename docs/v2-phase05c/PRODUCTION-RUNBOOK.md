# Teka V2 production tooling: Phase 05-C work order A

**Status 2026-12-06: tested offline and locally (fake Docker, a built operator image, rendered Compose). Nothing here was run
against production or a remote host. It authorizes nothing.** Results are recorded and re-checked against archived receipts by Claude Code (no Codex verification); see §5. V2 stays disabled in production. Every step below needs its own written owner authorization.

This replaces the manual `docker compose -f … -f compose.v2-release.yaml` procedure of
`docs/v2-phase05b/ops/apply-rollback.md` §4–§6 (gate H). **There is no manual path:** the overlay is applied only by
`teka-release.sh v2-enable`, which holds the same `releases/.lock` as `load`/`deploy`/`rollback`.

## 1. Interface (for the rehearsal task)

### 1.1 New files

| File | Role |
| --- | --- |
| `deploy/ovh/compose.v2-release.yaml` | Reviewed overlay for the `web` service (read-only digest-pinned media bind, two app flags). Installed as `$ROOT/kit-teka/compose.v2-release.yaml`; pinned by `V2_OVERLAY_SHA256`. |
| `deploy/ovh/compose.migrator-v2.yaml` | One-shot signed-operator service `v2operator` (project `teka-prod-dbops`, same hardening, secrets and egress network as `compose.migrator.yaml`). |
| `deploy/ovh/web/teka-release.sh` | Two new commands, `v2-enable` and `v2-disable`; `status` reports V2; `deploy`/`rollback`/restore close V2. |

### 1.2 Target configuration (`teka-release-target.conf`, optional keys; all three absent = V2 unavailable)

```text
V2_MEDIA_ROOT=/srv/tootiye/production/media/v2-release   # absolute; layout <root>/<sha256 of manifest.json>/…
V2_OVERLAY_SHA256=<64 hex of kit-teka/compose.v2-release.yaml>
V2_COMMON_MANIFEST_SHA256=<64 hex>                        # optional shared bundle; must exist under the media root
```

`V2_MEDIA_ROOT` and `V2_OVERLAY_SHA256` must appear together. A present but invalid value refuses (never defaulted).

### 1.3 Commands

```text
teka-release.sh --root DIR v2-enable IMAGE_ID RELEASE_SHA --confirm=v2-<first 12 hex of IMAGE_ID> [--dry-run]
teka-release.sh --root DIR v2-disable --confirm=v2-disable [--recover-stale-lock] [--dry-run]
teka-release.sh --root DIR status        # now prints "v2: disabled | opt-in image=… release=…" and drift warnings
```

Exit codes follow the tool header: 0 done | 1 refused, nothing changed | 3 enable failed, base application restored and
verified | 4 restore not verified (act manually).

**Lock recovery (`v2-disable` only; post-closure review fixes 2026-12-06).** A held `releases/.lock` is recovered only
when it is provably stale, and only the exact lock *instance* that was judged is ever moved: recoveries are serialised
by `flock` on `releases/.lock-recovery` (a second `v2-disable` meanwhile is refused); the tool reads the lock directory's
identity (device, inode, birth and modification time), its owner record, and the identity again, and decides
live/dead/unknown — and the one-minute age of an ownerless lock — from that single observation. It then moves the lock
to `releases/.lock.stale-<UTC>.<pid>` with `mv -n -T` and checks the moved directory's identity and owner bytes. If they
differ (the lock was replaced in between), it puts the lock back with `mv -n -T` (never over, never inside a lock created
meanwhile) and refuses with nothing changed. If a new lock appeared in that window, the moved lock **stays** at
`releases/.lock.stale-*`, the refusal names it and the audit log records `lock recovery aborted`: run `status`, establish
from the owner record (PID + start time) whether that holder still runs, and only then restore or discard it by hand.
Recovery needs `flock` and GNU `stat` (present on the Debian target; refused elsewhere).

**Lock publication and recovery, second review (2026-12-06, after `4476507`).** Both tools publish only *complete*
locks: the owner record (PID, start time, command) is written into a private temp directory `releases/.lock.new.<pid>`
(`.dbops-lock.new.<pid>` for `teka-dbops.sh`), which is then renamed onto the lock name with `mv -n -T`; the lock is
held only if the temp is gone **and** the lock's owner record is exactly the one written (coreutils 9.1 `mv -n` exits 0
when it skips). A lock directory written by these tools therefore never exists without its owner record, however long
its holder pauses, and an ownerless lock can only come from an older tool or a manual `mkdir`. If the owner record
cannot be written (disk full, read-only), the run refuses with "cannot write the lock owner record", leaves neither a
lock nor a temp, and exits 1. A temp left by a crash blocks nothing; `status` (both tools) reports it as "unpublished
lock temp", naming whether its process still runs. Recovery does **not** delete temps: remove one by hand once
`status` says its process no longer runs. `v2-disable --dry-run` now applies exactly the real run's lock judgement
(live holder, ownerless lock without `--recover-stale-lock`, ownerless lock under a minute old, `flock`/GNU `stat`
missing, a recovery already running, `.lock` not a plain directory: all refused) without moving anything and without
creating `releases/.lock-recovery`. If the holder releases the lock while `v2-disable` examines it, `v2-disable` takes
the free lock once instead of refusing. After a verified move aside the audit log records
`stale lock moved aside by v2-disable holder=… moved=.lock.stale-…` at once; if another operation then takes `.lock`
first, the refusal names the `.lock.stale-*` path, says V2 is **not** closed, and the audit records
`lock recovery incomplete`. If what was moved is not the judged lock directory (e.g. replaced by a file meanwhile), it is
put back and the refusal says so.

### 1.4 Opt-in record, inheritance and closure

* **Default disabled.** No `releases/v2.env` = base compose file only, exactly the pre-05-C command lines. Existing
  releases and fresh installs never have the file, so nothing changes for them.
* **Record:** `releases/v2.env` (root-only, written atomically under the lock, after the overlay container is verified):
  `V2_OPTIN_IMAGE_ID`, `V2_OPTIN_RELEASE`, `V2_OPTIN_AT`, plus the Compose variables
  `TEKA_V2_MEDIA_HOST_ROOT`, `TEKA_V2_RELEASE_OPT_IN=canonical_pilot`, `TEKA_V2_RELEASE_CONFIRM_OPT_IN=invited_households_only`
  and optionally `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN`. The values come from the reviewed conf, never an argument.
* **Bound to one image.** `v2-enable` requires `IMAGE_ID` = the recorded current image = the running, healthy, ready
  image, loaded through a verified approved bundle of the configured approval kind. It consumes no approval.
* **Never inherited.** `deploy` and `rollback` (and the automatic restore after a failed deploy) run on the base file only
  and move `v2.env` to `releases/v2.closed-<UTC stamp>` *before* recreating the container. A new image needs a new
  explicit `v2-enable`. A failed deploy therefore also closes V2.
* **Idempotent:** `v2-enable` on an identical record re-verifies and exits 0 without recreating; `v2-disable` with no
  record exits 0 without recreating.
* **Opening V2 in the app is not activation.** Database switches stay false until the signed operator sets them
  (§3). Rollback/disable never touch the database; switch off first (§4).

### 1.5 Media validation (every `v2-enable`, under the lock)

Media root trusted (operator-owned, not group/world-writable, not a symlink); every entry is a directory named by 64 hex;
each holds a regular `manifest.json` whose sha256 equals the directory name; no symlink or special file anywhere; nothing
group/world-writable; the optional common digest exists. Mounted read-only (`rw=false` re-checked from `docker inspect`
after start; any other value rolls back).

**MH-2 (added 2026-12-08, Phase 07-B):** the media root is append-only. Never delete, move, edit or overwrite a manifest
root `<root>/<sha256>/` or a file in it, also not after a correction or a new month; every release runs the byte check of
`docs/v2-phase07b/ops/MEDIA-BACKUP.md` § 5 (backup `compare`, MH-2-checked backup, `media-history-check.ts`) and stops on
any failure.

## 2. Enable and disable

```sh
T="$ROOT/kit-teka/teka-release.sh"
sudo "$T" --root "$ROOT" status
sudo "$T" --root "$ROOT" v2-enable "$IMAGE_ID" "$SHA" --confirm="v2-${IMAGE_ID:7:12}" --dry-run
sudo "$T" --root "$ROOT" v2-enable "$IMAGE_ID" "$SHA" --confirm="v2-${IMAGE_ID:7:12}"
sudo "$T" --root "$ROOT" v2-disable --confirm=v2-disable
```

## 3. Signed operator (one-shot migrator image), launched only by `teka-dbops.sh` (B1, closure 2026-12-06)

```sh
D="$ROOT/kit-teka/teka-dbops.sh"
sudo "$D" --root "$ROOT" status
# inputs: one reviewed directory $ROOT/operator-input/<name> (operator-owned, no symlink, nothing group/world writable)
sudo "$D" --root "$ROOT" v2-operator "$SHA" "<name>" --confirm="op-${MIGRATOR_IMAGE_ID:7:12}" --dry-run -- calendar …
sudo "$D" --root "$ROOT" v2-operator "$SHA" "<name>" --confirm="op-${MIGRATOR_IMAGE_ID:7:12}" -- \
  calendar --operator "<name>" --database teka_production [--execute --approval /v2in/approval.json …]
```

The launcher never takes an image or identifier from the shell. Image = `MIGRATOR_IMAGE_ID` of the verified, approved
`releases/approved/<sha>.env` (immutable `sha256:` ID; the local tag `teka-edu-production-migrator:<sha>` must still
resolve to it; arch/os/user/revision/title checked). New target-conf keys (root-owned file): `MIGRATOR_COMPOSE_SHA256`,
`V2_OPERATOR_COMPOSE_SHA256` (both compose files pinned byte-for-byte), `DBOPS_EXPECTED_SYSTEM_IDENTIFIER`,
`V2_APPROVER_KEY_SHA256`; the media root is the validated `V2_MEDIA_ROOT`. Compose must render exactly the one service on
exactly the pinned image. Its lock `releases/.dbops-lock` is separate: an operator session never blocks `v2-disable`
or `rollback` (emergency paths); `deploy` and `v2-enable` refuse while it is held; a database operation is refused
while a web release operation holds `releases/.lock`. Both tools take their OWN lock first and only then check the
other's (`teka-dbops.sh` creates `.dbops-lock`, then refuses and releases it if `.lock` exists; `deploy`/`v2-enable`
take `.lock`, then refuse if `.dbops-lock` exists), so two interleaved operations can never both proceed (post-closure
review fix 2026-12-06; before, dbops checked `.lock` before creating its own lock). "Creates" means publishes a
complete lock (owner record written in `.dbops-lock.new.<pid>`, then renamed with `mv -n -T`; §1.3), so the order holds
at the publication step; an owner record that cannot be written refuses with nothing launched and no lock left. A malformed or duplicated
`V2_COMMON_MANIFEST_SHA256` refuses the operator launch (it was previously treated as unset). On Linux both tools pass Docker root's own `HOME` (never an
inherited one: `sudo -E` cannot select a daemon or a compose plugin) and require the `default` Docker context. Start and end (exit code,
argument hash, never the arguments) are audited. The V1 `migrator` service uses the same launcher
(`migrator <sha> --confirm=db-<12 hex> -- verify|migrate …|curriculum|provision-role …`).

The container entrypoint is fixed to `scripts/operator/v2-release.ts --production`; subcommands are those of
`docs/v2-phase05b/publishing.md` (`calendar`, `publish`, `invite`, `revoke`, `switches`). Database access is the native
`readMigratorSettings`/`connectMigrator` path (pinned private endpoint, Teka CA from the `teka_db_ca.pem` secret, TLS 1.3,
`teka_migrator`, cluster-identifier proof). Inputs (approval, signature, approver public key, package, pins) are one
read-only bind at `/v2in`; media at `/srv/teka-v2-release-media` read-only. Order of authority is unchanged: environment
guard → signed envelope → `--database` → typed confirmation → connection. Dry runs open nothing.

## 4. Emergency deactivation and rollback

Two independent paths; either one makes V2 unreachable, and both are idempotent.

1. **Database switches (primary, no restart):** `teka-dbops.sh … v2-operator <sha> <name> --confirm=op-… --
   switches --state off --operator … --database teka_production --execute` (no envelope; immediate). `revoke` closes
   one household. Works whatever state the web container or `releases/` is in.
2. **Application overlay:** `teka-release.sh … v2-disable --confirm=v2-disable` (or `rollback --confirm=rollback`,
   which closes V2 as a side effect). B3 behaviour (closure 2026-12-06), every case covered by
   `deploy/ovh/web/tests/test-teka-release.sh`:

   | State found | Result |
   | --- | --- |
   | V2 open on the recorded current release | recreate from `teka.env`, verify healthy/ready and no V2 settings, archive the record (exit 0) |
   | Lock left by a dead process (owner record PID + start time no longer live) | lock moved to `releases/.lock.stale-*` (kept as evidence), audited, then closed as above |
   | Lock without an owner record (older tool or manual `mkdir`; the current tools never publish one) | refused unless `--recover-stale-lock` is given explicitly, and never while the lock is less than a minute old |
   | `releases/.lock` is not a plain directory | **refused**, nothing moved; resolve by hand (§1.3) |
   | Holder releases the lock while `v2-disable` examines it | the free lock is taken once and V2 closed (no refusal) |
   | Stale lock moved aside, then another operation takes `.lock` first | **refused, V2 not closed**; the move is audited (`stale lock moved aside …`, `lock recovery incomplete`) and the refusal names the `.lock.stale-*` path |
   | Owner record cannot be written (disk full, read-only) | **refused**, no lock and no temp left: fix the disk and rerun, or use path 1 |
   | `--dry-run` | the same lock judgement as the real run (every refusal above), nothing moved or created |
   | Two recoveries at once | serialised by `flock`: the second is refused (nothing changed); see §1.3 |
   | Lock replaced between the judgement and the move (another operation took the name) | only the judged instance (directory identity + owner bytes) is ever moved; otherwise put back with `mv -n -T` and refused; if a new lock appeared meanwhile, the moved one is kept as `releases/.lock.stale-*`, named and audited (`lock recovery aborted`): resolve by hand (§1.3) |
   | Own lock replaced while running | a process only ever removes a lock whose owner record names its PID (both tools; tested by replacing the record mid-run) |
   | Container not Compose project `tootiye-prod` / service `web` | **refused** before any recreate, also by `--dry-run` (post-closure review fix): use path 1 |
   | Lock held by a live process | **refused**, never overridden: wait, or use path 1 |
   | Residual `releases/v2.env.next` (interrupted `v2-enable`) | removed and audited, then closed |
   | Record present, container already without V2 settings | record archived, no recreate (`record-only`) |
   | Container on the recorded *previous* release (interrupted rollback/deploy) | recreate exactly that release from `teka.env.prev` |
   | Any other running image carrying V2 (drift) | **refused (fail-closed), nothing recreated**: use path 1, then investigate |
   | No `releases/` and no V2 settings / already disabled | no-op, exit 0 (repeatable) |
   | No `releases/` but V2 settings present | **refused** (previously exited 0): use path 1 |

   `status` names the lock holder (live/dead/unknown), unpublished lock temps (`.lock.new.*`, `.dbops-lock.new.*`) and a
   residual `v2.env.next`.
3. Schema, data, approvals and media folders are kept. Migrations are forward only.
4. **After an application rollback to V1** the database stays at its forward head (0031 for the Phase 08 release;
   this sentence first said 0026, from Phase 05-C) and the exact V1 *migrator* refuses the extra
   V2 schemas (B2). Database tooling (verify, backup checks, switches) keeps using the newer, schema-compatible migrator
   of the release that applied the migrations, through `teka-dbops.sh <newer sha>`; its approved evidence and image are
   kept by `rollback` (see `ROLLBACK-REHEARSAL.md` § Operational rollback).

## 5. Tests (all offline)

| Test | Covers | State 2026-12-06 |
| --- | --- | --- |
| `deploy/ovh/web/tests/test-teka-release.sh` (incl. "Phase 05-C" scenarios, fake Docker, disposable container only) | default-disabled, config validation, media/overlay refusals, enable record + idempotence, failed enable restore (exit 3), no inheritance on deploy / failed deploy / rollback, disable, manual-overlay detection, offline-mode evidence, lock, static "no manual path" | **815/815 offline assertions passed** 2026-12-06 after the second post-closure review (log `/private/tmp/teka-v2-phase05c.P30Na8/postreview2-fake-release.log`; `evidence/fake-docker-scenarios.txt` holds the earlier 513-assertion run) |
| `deploy/ovh/web/tests/test_v2_tooling.py` and the existing Python release tests (`test_teka_release.py`, `test_offline_*.py`, `test_workflows.py`) | overlay, operator Compose file, tool and application constants agree; close-before-recreate ordering; no operator code in the release tool; unchanged contracts | **168 Python release tests OK** 2026-12-06 after the second post-closure review (log `/private/tmp/teka-v2-phase05c.P30Na8/postreview2-python.log`; `evidence/python-release.txt` holds the earlier 154-test run) |
| Rendered Compose (base, overlay, operator) | closed default, read-only media mount, capability drops | **Rendered output matches** (`evidence/compose-render.txt`) |
| Built Linux operator image, `calendar` dry run | image closure, entrypoint, no network | **Passed under `--network none`** (`evidence/operator-calendar-dry-run.txt`) |
| Final strictly integrated operator test; optional exact operator proof | operator + release tool + V1 image together | **Passed locally 2026-12-06:** operator 28/28 (incl. 8 negative guards), exact V1 smoke 29 PASS + 1 NOT_EXECUTED by design (`evidence/operator-exact/run.txt`) |

Re-run: `python3 -I deploy/ovh/web/tests/test_v2_tooling.py`, then the container command in the header of
`test-teka-release.sh` (mount the checkout read-only at `/src`).

## 6. Known gaps and deviations

1. **Production-migrator image closure (image now built and run for the `calendar` dry run only; other subcommands not run in it).** The `production-migrator` stage
   now copies the operator (`scripts/operator/v2-release.ts`, `scripts/v2/release-lib.ts`) and exactly
   `content/v2/foundations` (the directory `readFoundationsPackage` lists; no other `content/`, media or test helper).
   `tools/production-migrator` declares and locks `zod` 4.6.7 (identical to the root lock entry; the actually imported
   packages are only drizzle-orm, pg and zod). `check-lock.mjs` still requires root-lock identity, and
   `test_v2_tooling.py` (`MigratorImageClosure`) fails if an imported package, the foundations copy or the lock entry is
   missing, or if a broad directory is copied. Still needed: a fresh **signed** build of that image for release (the local build
   is not that). Rendering of `compose.migrator-v2.yaml` is covered by item 2.
2. **Compose rendering: verified locally.** The rendered output matches the closed default, read-only media mount and capability
   drops. Not covered: rendering on the production host with its real env files.
3. **Real Docker behaviour still assumed in `ctr_v2_state` (only fake Docker exercised it):** `docker inspect` `.Mounts` / `.Config.Env` formats, and that
   Compose keeps an empty `TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256=` entry or drops it (both are accepted).
4. **Signed operator is not integrated with the release lock.** It is a separate one-shot project and takes its own
   database advisory lock; it does not take `releases/.lock`. The ordering with `v2-enable` is procedural (§4). The final strictly integrated operator test is pending (§5).
5. **Offline-signed mode:** the first-release gate makes any later `deploy` impossible in that mode, so a V2 opt-in after
   the first release works only because `v2-enable` does not use that gate. A future GitHub-mode release is the normal path.
6. **Not changed:** `docs/v2-phase05b/ops/apply-rollback.md` still describes the manual overlay (superseded by this file);
   the base `compose.production.yaml`, the migrations and the application are untouched. `scripts/operator/v2-release.ts`
   and `scripts/v2/release-lib.ts` needed no change.
7. **Not covered by anything here:** the signed-envelope behaviours (calendar, publish, invite, activation order,
   revocation) are those already tested in Phase 05-B; this order adds the container/TLS path around them only.
