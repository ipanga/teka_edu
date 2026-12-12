# Phase 10-A: backup architecture (DB + V2 media), reuse-only

Written 2026-12-12 by Claude Code, workstream BACKUP, branch `claude/v2-p10a-backup`. **Local only.** Nothing here was
run against production: no SSH, no `aws`/S3 call, no OVH or Better Stack action. Every production step is in
[BACKUP-INSTALL.md](BACKUP-INSTALL.md) and needs the owner's explicit authorization for that step.

Review status: § 12 lists what the fresh-context reviewer checked.

## 1. Current state (2026-12-12)

The coordinator verified these facts on production on 2026-12-12. Sources: `docs/v2-phase09b/PRODUCTION-LOG.md`, the
OVH backup handoff (`migration_ovhcloud/docs/handoffs/OVHCLOUD_BACKUP_AND_DISASTER_RECOVERY_HANDOFF_FOR_TEKA_EDU.md`),
and `migration_ovhcloud/infra/monitoring/heartbeat/README.md`.

| Item | State |
|---|---|
| Hosts | WEB `vps-fd370808`, DB `vps-34a67c11` (OVH). Never the `teka-rdc-*` hosts |
| Release | V2 private pilot live, release `91922b75`, `teka_production` at migration 0032 |
| DB, 15-minute snapshot | `teka-db-snapshot.timer` on DB at :07/:22/:37/:52 (+≤ 60 s). Encrypted `pg_dump -Fc` with a signed snapshot identity. Prefix `postgresql/teka_production/{snap15,daily}/`, COMPLIANCE per object: snap15 2 days, daily 35 days. Heartbeat through the existing `ovh-heartbeat` hook. Restore proven (AUTH-SNAP-3, 2026-12-12 08:44: Mac restore PASS, RECEIPT VALID) |
| DB, shared nightly | `ovh-db-backup.sh` at 02:00 UTC with `POSTGRES_DATABASES=()`, so **Teka is not included**. `pg_dumpall --globals-only` runs nightly, so the Teka roles are already in `postgresql/globals/` |
| Bucket | `ovh-vps-db-backups-2026`, `eu-west-par`, versioning on, Object Lock (default GOVERNANCE 30 d), SSE, no bucket policy (`NotImplemented`), lifecycle state to re-read (step D0) |
| DB-side jobs that touch WEB | `ovh-app-config-backup` (Sat 03:30) and `ovh-media-backup` (Sun 03:30) stream tar from WEB through the `ovh-media-export` forced command. `ovh-media-backup` writes `media/<site>/` and prunes to 2 per site |
| V2 media root (WEB) | `/srv/tootiye/production/media/v2-release/758206a9…/`: 444 files, 65 MB, root-owned, directories 755 and files 644 |
| V2 media backup (WEB) | `teka_media_backup.py` (`dd8972a8…`) in `/usr/local/lib/teka-edu-ops/media-backup/`, run **manually as root**. Encrypted repository `/srv/tootiye/backup/teka-media-backup/teka-v2-media` (age, same recipient as the DB backups): 1 manifest directory, 2 snapshots. **No timer, no off-site copy, no heartbeat** |
| `age` on WEB | 1.2.1 (apt), installed 2026-12-12 |
| `aws` CLI on WEB | **Unknown**: WEB has never held S3 credentials (handoff § 5: WEB initiates no backup) |
| Heartbeats | Better Stack heartbeats exist on DB only (`ovh-heartbeat` hook + `/etc/ovh-heartbeat/<unit>.url`). WEB has none |
| Age identity | Offline with the owner. The Mac copy is `~/.config/ovh-db-backup/identity.txt` |
| WEB free disk | 5.7 GiB available at 12:38 UTC (PRODUCTION-LOG). The disk is shared with FootRDC, ActuRDC and SportRDC |

### Gaps

1. The media repository exists only on WEB, as a manual backup. If WEB is lost, the backup is lost with the media.
2. No schedule, and no alert if a backup is missing.
3. Teka is absent from the nightly backup. § 5 decides whether that matters.

## 2. Design at a glance

```text
DB VPS (unchanged)                                 WEB VPS (new: units only, reusing the installed tool)
 teka-db-snapshot.timer  every 15 min ─┐            02:30 UTC teka-v2-media-backup.timer
 ovh-db-backup.timer     02:00 (no Teka) │             └ teka-v2-media-backup.service (user teka-media-backup, no network)
                                         │                 check-repo --require-encrypted → disk-guard ≥ 2 GiB
                                         │                 → backup --encrypt-to (incremental, MH-2 checks)
                                         │                 → verify --snapshot latest
                                         │                 OnSuccess → heartbeat {snapshot, snapshotSha256}
                                         │                           → teka-v2-media-offsite.service
                                         │                               push (copy only, COMPLIANCE 400 d, verify)
                                         │                               → check (listing + 64-object sample)
                                         │                               OnSuccess → heartbeat (same SHA)
                                         │                 OnFailure → /fail alert
                                         ▼             Sun 12:00 UTC teka-v2-media-offsite-check (full + 16 re-hashed)
             s3://ovh-vps-db-backups-2026/
               postgresql/teka_production/{snap15,daily}/   (existing, DB credentials)
               media/teka-v2/{config.json,objects/,index/,orphans/,snapshots/}  (new, prefix-scoped WEB credentials)
Owner Mac: monthly drill = pull (pinned by the heartbeat SHA) → verify --deep → restore → compare;
           DB drill = teka_restore_rehearsal.py on a daily/ object (as in AUTH-SNAP-3)
```

## 3. Daily encrypted media backup on WEB

### 3.1 What is reused

The 07-C units in `docs/v2-phase07c/ops/systemd/` are installed **unchanged**:

- `teka-v2-media-backup.{service,timer}`;
- `teka-v2-media-offsite.service`;
- `teka-v2-media-offsite-check.{service,timer}`;
- `teka-v2-media-heartbeat@.service` and `teka-v2-media-alert@.service`;
- `notify.sh`.

They were lab-tested on Ubuntu 26.04 with systemd 259: r11 105/105, `systemd-analyze verify` exit 0, and a security
exposure of 0.2 for the backup unit (`docs/v2-phase07c/ops/README.md` § 3.2). The tool already installed on WEB,
`teka_media_backup.py` `dd8972a8…`, is byte-identical to the one in this tree, so it is **not** reinstalled.

Phase 10-A adds:

- `docs/v2-phase10a/ops/systemd/teka-v2-media-backup.service.d/10-disk-guard.conf`: one extra `ExecStartPre` (§ 3.4);
- `deploy/ovh/backup/teka_media_ops_check.py`: the disk guard and a read-only `install-check`;
- `docs/v2-phase10a/ops/media-offsite.env`: final, non-secret destination values;
- two OVH user-policy files (§ 4.3).

### 3.2 Root or a dedicated user: **dedicated user `teka-media-backup`** (decision)

The repository was created by root on 2026-12-12. The tool requires that every repository directory belongs to the
user running it (`repo_layout_invalid`, review 4 B-4). The choice is therefore between two options:

- **(a)** keep root, and rewrite the units with `User=root`;
- **(b)** create the dedicated user and `chown -R` the repository to it once.

**Choice: (b).** Reasons:

1. **The job never needs root.** The media root is 755/644, so any user can read it, and no ACL is needed (the 07-C
   design assumed `root:1000 0750/0440` plus an ACL; production does not need one). The job writes only its own
   repository and its state directory.
2. **The units were tested this way.** The lab results, including the security exposure of 0.2, were measured with
   `User=teka-media-backup` and `PrivateUsers=yes`. With `User=root` those results would no longer apply. Even with
   an empty `CapabilityBoundingSet=`, uid 0 still owns `/etc`, `/srv` and the other tenants' files wherever
   `ProtectSystem` leaves them writable.
3. **The credential holder is not root.** The off-site job, which holds the S3 key, runs unprivileged and reads the
   repository read-only. A flaw in the off-site path cannot write the repository or read the media root (lab:
   "Least privilege" row).
4. **Mistakes fail safely.** Once the repository is chowned, a stray `sudo python3 … backup` as root is **refused**
   (`repo_layout_invalid`, exit 3) before anything is written. No file in the repository can end up owned by root,
   which would break the next timer run.

Cost of (b):

- One `chown -R` on a 65 MB repository. It changes metadata only, not bytes. Rollback is `chown -R root:root`.
- Manual post-publication runs change from `sudo python3 …` to `sudo -u teka-media-backup python3 …`
  (BACKUP-INSTALL § W10). The `--required-digests` file must be readable by that user, so the procedure copies it into
  the unit's state directory.

### 3.3 Schedule: 02:30 UTC (+ up to 5 min), daily

| Time (UTC) | Host | Job | Relevant to WEB? |
|---|---|---|---|
| every :07/:22/:37/:52 | DB | `teka-db-snapshot` (≈ 1 min) | no (DB-local `pg_dump`, upload from DB) |
| 02:00 | DB | `ovh-db-backup` (≈ 50 s) | no (MariaDB and PostgreSQL are on DB) |
| **02:30–02:35** | **WEB** | **`teka-v2-media-backup`, then `teka-v2-media-offsite`** | **yes: reads the media root, writes the repository, HTTPS to S3** |
| Sat 03:30 | DB | `ovh-app-config-backup` pulls a tar from WEB (≈ 25 s) | yes (WEB disk I/O) |
| Sun 03:30 | DB | `ovh-media-backup` pulls the WordPress uploads from WEB (≈ 8 min, 8.8 GB) | yes (WEB disk I/O) |
| Sun 12:00 | WEB | `teka-v2-media-offsite-check` (listing + HEADs + 16 GETs) | network only |

Why 02:30:

- It does not collide with any DB backup. No two jobs share a host resource at that time, and the 02:00 job has
  finished well before 02:30.
- It runs an hour before the only DB jobs that load WEB (Sat/Sun 03:30). Expected durations are seconds today and a
  few minutes at 2.5 GiB (hashing plus new uploads). If a run ever lasted an hour (`TimeoutStartSec=6h`), the overlap
  would only be extra `IOSchedulingClass=idle` reads on WEB.
- It falls outside the "no migration between 01:45 and 02:15" deployment rule.
- It is 03:30 in Kinshasa, the pilot's lowest-traffic hour.

Ordering. The earlier "DB first, media second" rule assumed one nightly dump. The 15-minute DB snapshot replaced it,
so a fixed order cannot guarantee that every digest a DB snapshot references is in the latest media snapshot. That
guarantee already comes from the post-publication backup with `--required-digests` (MEDIA-BACKUP § 4.1 step 4 and the
coverage gate RO-5). The append-only store (MH-2) means a digest present once is present in every later media
snapshot. The daily timer is the safety net for everything else.

### 3.4 Disk guard (new)

The repository holds a second, encrypted copy of every manifest root. There is no deduplication between roots
(`ARCHITECTURE-REVIEW.md` X8). So local usage grows by about **2× the media growth**: live root plus repository.

On 2026-12-12, WEB had 5.7 GiB free, shared with three production WordPress sites. A backup must never fill that disk.

`teka_media_ops_check.py disk-guard --min-free-mib 2048` refuses the run before anything is written. The unit then
fails and Better Stack receives `/fail`. Locally rehearsed: step `disk_guard_fails_and_alerts`.

2 GiB is a floor, not headroom. With 5.7 GiB free today, the headroom is ≈ 3.7 GiB. Local usage grows by ≈ 2× the
V2 media, so the guard trips after ≈ **1.8 GiB of new V2 media**: about 9 monthly roots of ≈ 200 MiB, and sooner if
the WordPress tenants grow. The R-1 decision point is set there (review finding 8).

## 4. Off-site copy to the existing bucket

### 4.1 Tool and behaviour (reused, 07-C/07-D, lab-tested)

`scripts/v2/media-backup/teka_media_offsite.py` (`b032ff30…`) copies the copy set (`config.json`, `objects/`,
`orphans/`, `index/`, then `snapshots/` last), never `tmp/` or `.lock`. It never overwrites or deletes:

- HEAD runs before each PUT;
- `put-object` sends Content-MD5 and `x-amz-meta-sha256`, with a per-object COMPLIANCE retention;
- HEAD after the PUT checks size, digest and ETag = MD5, and the retention is read back;
- an append-only ledger records each object's `VersionId`.

When nothing is new, the run makes one listing call. Every daily run then checks the listing plus a rotating 64-object
sample (digest, version, retention). The weekly check covers every object and re-hashes 16. The tool refuses
credentials in environment variables and any endpoint that is not HTTPS.

### 4.2 Prefix and retention (consistent with the DB prefix)

- **Prefix:** `media/teka-v2/`, as proposed in 07-C. Step D0 must confirm, read-only on DB, that the pruning in
  `ovh-media-backup.sh` only touches `media/<site>/` for the three WordPress sites. If it globbed `media/`, its
  `s3 rm` would put delete markers on Teka keys. COMPLIANCE would keep the versions, but the daily check would alert
  every day. If D0 cannot confirm the scope, use `teka-v2-media/` instead: change the two env lines and the two
  policy ARNs. The tool needs no change.
- **Lock mode:** COMPLIANCE, the same mode as `postgresql/teka_production/`, set explicitly on every object. The bucket
  default (GOVERNANCE 30 d) is never relied on.
- **Duration: 400 days.** The DB retentions (2 and 35 days) follow those objects' expiry. Media objects differ: a
  manifest root must stay restorable for as long as any retained DB dump or the live database references it. That
  means for good during the pilot year (MEDIA-BACKUP § 4.1, rule MH-2). 400 days covers a full school year plus the
  35-day DB window.
  - COMPLIANCE cannot be shortened or removed, even by the account owner. The cost is bounded by § 7.
  - After 400 days the objects stay in place: no lifecycle rule is added on `media/teka-v2/`, and the WEB key cannot
    delete. The owner can extend retention before a school year ends (`put-object-retention` with a later date is
    allowed under COMPLIANCE). That is a later decision.
- **Snapshots:** each run writes one small JSON (a few KiB). They are kept and locked like the objects; never pruned.
- **No lifecycle rule** for `media/teka-v2/` (nothing ever expires).
- Non-current versions: the tool never overwrites, so none are expected. A non-current version created by someone
  else stays locked for its retention, and the daily or weekly check reports it (`remote_new_version`).

### 4.3 Credentials: least privilege

WEB has no S3 credentials today. Only DB has them: profile `ovh-db-backup` in `/root/.aws`. That profile can put,
list and **delete** (the prune jobs delete). Whether it can bypass governance is unknown (handoff § 12).

| | **A. New prefix-scoped S3 user, push from WEB (recommended)** | D. Push via DB with the existing credentials |
|---|---|---|
| How | The owner creates the S3 user `teka-media-push` in the OVH Control Panel (Public Cloud › Object Storage › Users) and imports `ops/ovh-s3-policy-teka-media-push.json` (Users tab › `…` › *Import a policy*, per OVH's IAM guide, last updated 2026-11-05, read 2026-12-12). The key goes to WEB as a systemd credential | Add an argument (e.g. `teka-media-repo`) to WEB's shared `/usr/local/sbin/ovh-media-export` forced command. DB pulls the repository's copy set over wg0 into a local mirror and runs `teka_media_offsite.py push` there with `--aws-profile ovh-db-backup` |
| Rights of the uploading key | Put / Get / Put+Get retention **only under `media/teka-v2/*`**. ListBucket on the bucket (names only). **Explicit Deny** of DeleteObject, BypassGovernanceRetention, PutObjectLegalHold, PutObjectAcl, DeleteBucket, PutBucketVersioning | The shared key: put, list and **delete** on the **whole bucket** (every tenant's backups) |
| If WEB (internet-facing) is compromised | The attacker can add objects or new versions under `media/teka-v2/` only. Old versions stay locked (COMPLIANCE) and the checks report `remote_new_version`. No delete, nothing outside the prefix | WEB holds no S3 key at all (better). But DB root, which already holds the delete-capable key, gains a read path into WEB |
| Changes to shared things | None: one new user, WEB-only units | Edits the shared forced-command script (FootRDC/ActuRDC/SportRDC export path), adds a DB-side mirror (+2.5 GiB/year on DB), a DB timer and a second heartbeat on DB |
| Extra cost | None for the user or the policy (OVH charges storage and requests, not users; the IAM guide lists no charge). Storage increment as § 7 | Same storage; DB disk for the mirror |
| Tested | Lab r11 (systemd, stand-in S3) + this rehearsal | Not built, not tested |
| Owner actions | OVH console: create the user, import the policy, generate the S3 key, paste it on WEB through stdin; run the scope tests (BACKUP-INSTALL W6) | Approve the edit to the shared forced command; new DB timer; mirror sizing |

**Recommendation: A.** It is the only option where the copying key cannot delete or touch any other backup. It
changes nothing shared, and it is the design that was lab-tested.

OVH caveat (from the IAM guide):

- "implicit deny is not supported by OVHcloud Object Storage if the user is the bucket owner". The new user must
  therefore **not** be the bucket owner.
- The policy uses explicit Deny for the dangerous actions.
- Mandatory scope tests (BACKUP-INSTALL **W6**, never the irreversible W7) prove the scope **before** the first push:
  - PUT outside the prefix → AccessDenied;
  - DELETE inside the prefix → AccessDenied;
  - HEAD on a `postgresql/…` key → AccessDenied.
- If any of them succeeds, stop: revoke the key, and fall back to D (or to a separate bucket, which is the same
  service and has no new subscription, but needs its own owner decision).

Other limits:

- No `s3:prefix` condition is documented, so `ListBucket` lets the key **list object names** of the whole bucket
  (database names and timestamps, not contents). This is accepted and stated.
- **Versioned reads (review finding 1).** The tool always reads by version id: HEAD `--version-id` right after each
  put, check and adoption by version, and `pull --ledger` `get-object --version-id`. Under AWS semantics that needs
  `s3:GetObjectVersion`, and deleting a version needs `s3:DeleteObjectVersion`.
  - OVH's documented action table lists neither, and whether OVH folds them into `GetObject` / `DeleteObject` is
    **not verified**.
  - Both policies therefore Allow `s3:GetObjectVersion` and Deny `s3:DeleteObjectVersion`.
  - If OVH's import refuses these names, O1 removes them and records it.
  - Either way, W6 runs no-write probes: HEAD of an absent key must be 404, not 403; `get-object-retention` of an
    absent key must be NoSuchKey, not AccessDenied; a versioned delete must be AccessDenied.
  - W6 cannot exercise a versioned HEAD of a real object without writing one, so the first W7 put is the final proof.
    If it fails with `s3_head_failed`, that one object stays locked and the policy is fixed before the next run.

**Mac drill credentials:** a second user `teka-media-read` with `ops/ovh-s3-policy-teka-media-read.json` (Get, Get
retention, List; explicit Deny of every write). The owner creates it only for the drill and can disable its key
between drills. Fallback without a second user: run `pull` on DB with the existing profile into a 0700 temporary
directory, then transfer it to the Mac by the established route (as for the DB ciphertext in AUTH-SNAP-3).

## 5. Teka in the nightly `ovh-db-backup.sh`: **recommendation SKIP (keep the tool prepared)**

`teka_backup_include.py` (plan / preflight / apply / rollback) is ready (`a04be2bf…`). Analysis against the running
snapshot timer:

| Question | Answer |
|---|---|
| Do the two overlap in time? | Barely. The nightly starts at 02:00 and lasts ≈ 50 s today; the snapshots run at 01:52 and 02:07. Two concurrent `pg_dump`s would be safe (MVCC) anyway. The snapshot job does not take the shared lock, so neither can make the other fail (RECOVERY_RUNBOOK § 12.2) |
| Is it redundant? | **Largely.** The snapshot job already writes a daily set kept 35 days (COMPLIANCE), plus 2 days of 15-minute points. Each is a custom-format dump bound to a signed snapshot identity, and its restore is proven (AUTH-SNAP-3). The nightly would add one more dump a day, made `--no-owner --no-acl`: no grants, so a restore needs the reviewed provisioning SQL |
| Is the nightly copy usable for recovery? | Only in quarantine. RECOVERY_RUNBOOK § 1: "Any existing nightly backup on its own: **Never eligible**" for the adoption lane. It could serve only `teka_restore_rehearsal.py`-style inspection |
| What does inclusion cost? | (1) Teka's dump runs **after** the three MariaDB dumps and is skipped by any MariaDB failure. (2) A Teka failure fails the shared job and its heartbeat. Depending on the `set -e` position (unverified, `plan` shows it), it can also skip `pg_dumpall --globals-only`, which protects the roles of every PostgreSQL tenant. (3) Nightly DB dumps are **never pruned** (handoff § 13), so Teka would add a dump every night, forever. (4) It edits a shared root script |
| What would it add? | Pipeline diversity: a second code path, independent of the snapshot broker and its custodian key. That helps only if the snapshot job breaks, and that failure already alerts within 30 min (15-min heartbeat, 30-min grace) |

**Recommendation: skip for now.** Keep `teka_backup_include.py` prepared. Revisit (owner decision) if either:

- (a) the snapshot job fails for more than 24 h and cannot be repaired quickly. Then `plan` → `preflight` → `apply`
  as an emergency fallback (BACKUP-INSTALL § N, with its own sentence);
- (b) the owner wants a second, independent pipeline before inviting other households. In that case, first read the
  loop body and `set -e` position with `plan` (read-only), and add a Teka-only prune or lifecycle rule
  (e.g. `postgresql/teka_production/teka_production_*` 35 days) so the cost does not grow forever.

RELEASE-PLAN listed "AUTH-BACKUP-a … recommended soon" and said "snap15 already covers Teka with 2-day retention".
That note predates confirming that the **daily** set is kept 35 days. This document supersedes it.

## 6. Integrity checks, heartbeats and alerts

| Check | Where / when | What it proves | Signal |
|---|---|---|---|
| `check-repo --require-encrypted` | each backup run, before anything (`ExecStartPre`) | repository exists, age-encrypted, every snapshot parses | failure → `/fail` |
| disk guard | each backup run (`ExecStartPre`) | ≥ 2 GiB free before writing | failure → `/fail` |
| `backup` MH-2 checks | each run | no manifest root deleted or changed; every manifest and file hashes to its name; `--required-digests` after a publication | exit ≠ 0 → `/fail` |
| `verify --snapshot latest` | each run (`ExecStartPost`) | size + SHA-256 of every object and index of the new snapshot (no key) | failure → `/fail` |
| heartbeat body `{snapshot, snapshotSha256}` | each successful run | **out-of-band record** of the snapshot hash (age gives confidentiality, not authenticity; MEDIA-BACKUP § 3) | Better Stack keeps the body; the owner pins restores to it |
| off-site push verify | each run, each new object | HEAD size/digest/ETag=MD5; retention read-back ≥ 399 days | failure → off-site `/fail` |
| off-site `check` (sample 64) | each run (`ExecStartPost`) | every pushed object listed with its size; 64 HEADs: digest, VersionId, ETag, COMPLIANCE | failure → off-site `/fail` |
| weekly full check + 16 re-hashes | Sun 12:00 UTC | every object HEADed + retention; 16 downloaded and re-hashed (rotating weekly) | failure → off-site `/fail` |
| monthly Mac drill | owner, § 8 | pull pinned by the heartbeat SHA, `verify --deep` with the real identity, restore, compare | recorded in the release record |
| missed heartbeat | Better Stack | timer did not fire, WEB down, job hung | incident after period + grace |

Heartbeat pattern (the same contract as `ovh-heartbeat` on DB):

- The URL is in a root 0600 file and is never printed.
- Success is pinged only after exit 0.
- Any failure, timeout or kill sends `/fail`.
- The hook cannot change the job's result.

The 07-C notifier (`notify.sh`) adds the snapshot hash to the success body. It reads the URL from a systemd
credential and passes it to curl on stdin, so it never appears in argv or the journal.

Two Better Stack heartbeats:

- `Teka V2 media backup (daily 02:30 UTC)`: period 1 day, grace 2 h;
- `Teka V2 media off-site (daily)`: period 1 day, grace 3 h.

Each URL goes into **two** files with identical content, `/etc/teka-edu-ops/<job>-heartbeat.url` and `<job>-alert.url`:
the alert posts to `<url>/fail`. `install-check` verifies the two match without printing them.

If the Better Stack free plan cannot take two more heartbeats (it now has four: 535083, 535085, 535086 and
`teka-db-snapshot`), one heartbeat is enough. Put the same URL in all four files. The off-site job runs only after
the backup succeeds, so its daily success implies both. What is lost is only knowing which job failed; the journal
says which.

## 7. Retention and storage estimate

Measured on the pilot manifest root `758206a9…` (local copy, identical digest): 444 files, 66.8 MB.

| Type | Files | Bytes | Share |
|---|---|---|---|
| WAV | 298 | 62.4 MB | 94 % |
| WebP | 114 | 3.3 MB | 5 % |
| MP3 | 31 | 1.6 MB | 2 % |
| manifest.json | 1 | 0.15 MB | — |

That is **≈ 2.78 MB per lesson** (24 lessons).

| Scope | Media (live root) | Local repository (age, uncompressed tar) | Off-site |
|---|---|---|---|
| Pilot now (24 lessons) | 65 MB | ≈ 68 MB (+ indexes/snapshots, KiB) | same as the repository |
| 318-lesson Sept–Jan catalogue | 318 × 2.78 ≈ **0.88 GB (0.82 GiB)** | ≈ 0.85 GiB | same |
| One school year (≈ 10 months × ≈ 200 MiB monthly root, X8) + corrections | **≈ 2–2.5 GiB** (X8 estimate, consistent with the measured rate: 64 lessons/month × 2.78 MB ≈ 178 MB) | ≈ 2–2.5 GiB | ≈ 2–2.5 GiB |

The measured rate confirms the X8 estimate of 2–2.5 GiB per year with WAV. A correction adds a full copy of its root,
because roots are not deduplicated. Snapshot files add a few KiB per day, under 2 MiB per year.

Consequences:

- **WEB disk.** Live root plus repository need ≈ 4–5 GiB by the end of a full school year, against 5.7 GiB free today
  on a shared host. The disk guard stops the backup before that becomes an outage, but **the owner needs a capacity
  decision before ≈ 1.8 GiB of new V2 media**, when the disk guard would trip. Options: grow the WEB disk; move the repository to another volume;
  or convert WAV to a compressed format, which is a content decision and out of scope here. Tracked as risk R-1.
- **Bucket.** ≤ 2.5 GiB per year more, held ≥ 400 days. Object Storage is pay-per-use, so this is a small increment
  on the existing bill, **not a new service**. The per-GB rate was not read. The 07-C session could not read it
  either: the price page was truncated. The owner reads it in the Control Panel together with the bucket's real
  billed size; the handoff warns that non-current versions may make it far larger than the visible 22 GB.
- DB prefixes: unchanged (snap15 2 d, daily 35 d). D0 re-reads whether the Teka lifecycle rules of RECOVERY_RUNBOOK
  § 12.2 step 1 exist. Without them, expired Teka DB objects are kept, which is a cost and not a safety issue. It is not
  a small one for `snap15`: about 0.47 GB/day (R-11). By comparison, the whole V2 media year is ≤ 2.5 GiB.

## 8. Periodic isolated restore drills

| Drill | Cadence | Where | Procedure | Pass criteria |
|---|---|---|---|---|
| **DB** | monthly, and before every migration (already a gate) | owner Mac, disposable offline container | Fetch the newest `postgresql/teka_production/daily/…dump.zst.age` the established way (through DB, as in AUTH-SNAP-3). Then `teka_restore_rehearsal.py --encrypted … --key ~/.config/ovh-db-backup/identity.txt --expected-sha256 <object sha> --expected-system-identifier <recorded> --evidence-out restore.json` | exit 0; restored copy reads `closed`; migrations and schema digest equal the source; container removed |
| **Media** | monthly, after every publication month, and before inviting another household | owner Mac, new empty directories | BACKUP-INSTALL § W9. `teka_media_offsite.py pull --expect-snapshot-sha256 H --ledger <WEB ledger copy>` with H **from the Better Stack heartbeat body**, never from the bucket. Then `verify --deep --identity …` (identity read in place), `restore`, `compare`, delete the copy | every command exit 0; the restored file count equals the live root's; drill date and H recorded in the release record |
| **Combined** (optional, before wider activation) | once | Mac | The DB drill's restored database plus the restored media tree: `media-history-check.ts --release-root <restored>` (MEDIA-BACKUP § 4.3 step 5) | every published edition resolves with byte-verified files |

Pass and fail outcomes are recorded honestly. A drill never touches production and never restores over anything.

## 9. Reuse and cost

| Reused | New |
|---|---|
| Bucket, endpoint, versioning, Object Lock | Prefix `media/teka-v2/` |
| age recipient and the owner's offline identity | — |
| `teka_media_backup.py` (installed, unchanged) | — |
| `teka_media_offsite.py`, 07-C units, `notify.sh` (lab-tested, not yet installed) | Drop-in `10-disk-guard.conf`, `teka_media_ops_check.py` |
| Better Stack account and its heartbeat pattern | 2 heartbeats (or 1, § 6) |
| `teka_restore_rehearsal.py`, `teka_backup_include.py` (prepared, unchanged) | — |
| OVH Public Cloud project | 1 S3 user (+ 1 optional read-only user): no charge per user |

**New paid services: 0.** Recurring cost: only the storage increment of § 7 on the existing pay-per-use bucket
(rate not read), plus a possible WEB disk upgrade if the owner chooses it at R-1.

## 10. Risks

| # | Risk | Mitigation / status |
|---|---|---|
| R-1 | WEB disk: live root + repository grow ≈ 2× media; 5.7 GiB free, shared host | disk guard (fails before writing, alerts); owner capacity decision before ≈ 1.8 GiB of new V2 media (the guard trips there) |
| R-2 | OVH may not enforce the prefix policy for this user (owner caveat) | scope tests W6 before any push; fallback D |
| R-3 | `aws` CLI on WEB unknown, never run under the unit's `MemoryDenyWriteExecute` | D0 reads how DB's CLI was installed; W1 installs the same way; W7 runs the first push through the real unit; a snap-installed `aws` is a stop line at W1; rollback drop-in `MemoryDenyWriteExecute=no` documented (W7) |
| R-4 | `ovh-media-backup` pruning scope unverified | D0 read-only check; alternative prefix `teka-v2-media/` |
| R-5 | Authenticity: anyone with the push key can add a self-consistent forged snapshot | restores always pinned to the heartbeat SHA (out of band); `remote_not_in_ledger` / `remote_new_version` alerts |
| R-6 | Same age identity for every backup; Mac copy + owner offline copy | unchanged (handoff risk R: a second offline copy is still recommended) |
| R-7 | OVH account loss loses WEB, DB and the bucket together | an occasional owner-held offline copy of one media pull + one `daily/` DB set (RECOVERY_RUNBOOK § 12.1), not automated |
| R-8 | 400-day COMPLIANCE is irreversible | intended; bounded size (§ 7) **for the honest tool only**: see R-12 |
| R-12 | (review S1) A compromised WEB holding the push key could put large objects under `media/teka-v2/` with a COMPLIANCE date far in the future. Nobody, not even the account owner, could then delete them, so the storage cost would be permanent | No OVH condition key limiting retention is documented, so this is **accepted and stated**. The daily check alerts on any unknown object (`remote_not_in_ledger`); the owner can then revoke the key at once. Exposure is limited to what can be uploaded before that alert |
| R-13 | (review S2) aws CLI ≥ 2.23 sends CRC checksums by default; some S3-compatible endpoints reject them | W1 installs DB's exact version. If W7 fails on checksums, add `AWS_REQUEST_CHECKSUM_CALCULATION=when_required` and `AWS_RESPONSE_CHECKSUM_VALIDATION=when_required` to the env file, which `install-check` allows. The units cannot use a config file (`AWS_CONFIG_FILE=/dev/null`) |
| R-14 | (review S3) `OnSuccess=` needs systemd ≥ 249; an older systemd ignores it, so the off-site copy would never run | W0 stop line on `systemctl --version` < 249 |
| R-9 | The ledger lives only on WEB; after a WEB loss, a pull takes the current versions | the pinned `--expect-snapshot-sha256` catches any replaced object; copy the ledger to the Mac at each monthly drill |
| R-10 | Better Stack free-plan heartbeat limit | single-heartbeat variant (§ 6) |
| R-11 | Existing, outside this design: if the Teka DB lifecycle rules of RECOVERY_RUNBOOK § 12.2 step 1 were never applied, every `snap15` object (≈ 4.9 MB encrypted, 2026-12-11 drill) is kept after its 2-day lock: ≈ 96 × 4.9 MB ≈ 0.47 GB/day, ≈ 14 GB/month | D0 reads the lifecycle configuration (read-only); applying the rules is a separate owner decision (merge into any existing configuration) |

## 11. What was tested locally (2026-12-12)

- `python3 -I deploy/ovh/backup/tests/run_all.py`: the existing suites plus the new `test_media_ops_check.py`.
- `python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests`: the existing media suites, unchanged
  tools.
- End-to-end rehearsal (`docs/v2-phase10a/ops/rehearsal/media_e2e_rehearsal.py`). It reads the **real unit files**
  and runs their command lines with production paths remapped. Inputs and stand-ins:
  - the real pilot root `758206a9…` (444 files);
  - the real age recipient for encryption, and the real identity, read in place, for the restore;
  - `fake_aws.py` standing in for S3;
  - a stub on 127.0.0.1 standing in for Better Stack.

  Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/backup/`.

Results:

| Run | Result |
|---|---|
| `run_all.py` | 175/175 OK (152 existing + 23 new) |
| media-backup suite | 122/122 OK |
| Rehearsal r1 | 15/23. The failures were wrong expectations in the script: a new snapshot is pushed every day, and the heartbeat to pin is the latest one |
| Rehearsal r2 | 23/23 |
| Rehearsal r3 | 23/23, on the post-review script; its SHA-256 is in `media-e2e-r3.script.sha256` |

**Not verified:**

- `systemd-analyze verify` and `security` on these files: not available on macOS. The 07-C units passed both in the
  r11 Linux lab; the new drop-in did not.
- amd64 / the WEB kernel.
- Real OVH S3 (policy enforcement, `aws` CLI on WEB under MDWE, retention strings).
- Better Stack.
- WEB facts not read in this session: user absence, the recipients file path, `aws` absence, free space today.
  BACKUP-INSTALL step W0 reads them read-only first.

## 12. Independent review

See the final section of [BACKUP-INSTALL.md](BACKUP-INSTALL.md) (§ R): findings and resolutions.
