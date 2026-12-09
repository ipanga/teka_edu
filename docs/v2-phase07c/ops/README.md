# Phase 07-C ops: release candidate with 0028, production-shaped rehearsal, off-site media backup, resources

Written 2026-12-08 by Claude Code (ops work stream), branch `claude/v2-p07c-ops` from `fed6462`. **Local only.** Nothing
was deployed, pushed, migrated in production or published. No VPS, Grafana, Better Stack, bucket or real key was
touched; nobody logged in anywhere. Every key used was a synthetic local rehearsal key. **Self-review only:** no
fresh-context reviewer has checked this work. CLAUDE.md requires one for release and migration changes, so the
coordinator must schedule it.

Evidence (append-only): `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/ops/`.

## 1. Release-candidate pins (migration 0028; placeholders for 0029 and 0030)

> **Phase 08 correction (2026-12-09, gates R04/R06).** The table below is the historical 07-C pin set (tree `fed6462`,
> head 0028). The release tree is now head **0031** (32 journal entries). The current pins are in § 1.0 just below;
> § 1.1 is rewritten for the 0031 release (migrate BEFORE the app deploy). The local image IDs are never release artifacts.

### 1.0 Phase 08 re-pin on the final tree (head `0031_v2_not_assessed`)

Computed with `shasum -a 256` on `claude/v2-p08-relfix` (tree of commit `909d586`); the migration files 0024–0031 are
also pinned in code (`scripts/db/production/production-db.ts` 0030/0031 journal identities; `tests/unit/production-purpose.test.ts`).

| Artifact | SHA-256 |
|---|---|
| `meta/_journal.json` (32 entries; last `0031_v2_not_assessed`, `when` 1797500000000) | `9a90af6bcb5952bcb6e4840fcd2f16f5a7535ca8ebf6cc3f6415b5528b6116f3` |
| `0024_v2_foundations.sql` | `ed142241b7a12394480858e7ad027fcef33b7d608d4045b2b6d253a83708e00e` |
| `0025_v2_pilot.sql` | `76d5bdb2a2afc65c758778f637071670d4e365deb6137f30ccc406e01058eeb0` |
| `0026_v2_release.sql` | `cfd6a59128d79508d48f7f3c8c60bacdb9824c7fd79bbd38c55e16d05526d147` |
| `0027_v2_calendar_learning_days.sql` | `234eded089abcbc3331e6431fc95eb5c6053199c994d2ad96905a48a48b92fab` |
| `0028_v2_resume_and_history.sql` | `3d778a768ba19e01b9bbee36a555dc1165b8ed26b22bb922d16b80c820bd44e9` |
| `0029_v2_security_admin.sql` | `4866d740ad9db9378c3d87839bd03917f16d9b6a35f05f4e07b4bee62576bb7d` |
| `0030_v2_superadmin_console.sql` (= `V2_SUPERADMIN_MIGRATION.hash`) | `af1283d7fc9dce24091208af3da4f2198a8db7a19b4ae92241c418f59f07c0e1` |
| `0031_v2_not_assessed.sql` (= `V2_NOT_ASSESSED_MIGRATION.hash`) | `d436cf7c8a191477db9af71436e95079370920cd4de88ad662c57f4abe86034d` |
| Down `docs/v2-phase07d1/player/rollback-0031.sql` | `521e25905776589f73943e16a4bce6bbe03417b55496555c7c3e8e99c19375da` |
| Down `docs/v2-phase07c/superadmin/rollback-0030.sql` | `8be86358b7e1cde0976c88ab4ccbdf2e904e54a44616e3a615b7a18f76175eb8` |
| Down `docs/v2-phase07c/security/rollback-0029.sql` | `ea3850b2371f5f8b74629bf4877b429786d67381d1a1e884442a42c3280fb4de` |
| Down `docs/v2-phase07b1/enrollment/rollback-0028.sql` | `da3628d4e8fe72d673d7cc76df41224e9ef696b7710ae329693b4421b5143d36` |
| Down `docs/v2-phase06/rollback-0027.sql` | `d12c3f64fb44f649d2b9aefd2d66689f5ba046f3ed74abb8d91a879c29e0f103` |
| `scripts/db/production/run.ts` / `run-lib.ts` / `production-db.ts` | `c7740009…6651` / `40b4ccc4…007d` / `fd1414b1…152e` |
| `scripts/v2/rollback-preflight.ts` | `c767d44ef88db5ed1197f2317354bcd31fc4b20539a1cc7cf6c09cb8e6a0fae9` |
| `deploy/ovh/db/provision-teka-production.sql` (unchanged) | `c4472871bc3a63a35c4fac8c4b95f304ffda187e374cf87c8cb2ac816d0368d5` |
| `deploy/ovh/compose.production.yaml` (unchanged, = installed V1 Compose) | `51150d3dadbab3c364b1a59da559eddee999faf583d6310043a6891b35731ebd` |
| Exact V1 rollback image (release `17d3b785`, linux/amd64) | `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d` |

The production migration files 0000–0023 of this tree are byte-identical to the V1 release commit `17d3b785`, and its
journal is exactly this tree's first 24 entries (checked by `scripts/v2/phase05c-rehearsal/upgrade.sh`, step
`up_v1_prefix_equal_to_v1_release`), so `migrate` needs no `--accept-changed-applied` on production's recorded journal.

### 1.0b Historical 07-C pins (tree `fed6462`, head 0028)

These pins come from `artifacts.json` of the rehearsal run in § 2 (candidate `fed6462`, the exact tree):

| Artifact | SHA-256 / ID |
|---|---|
| `git archive fed6462` (build context) | `c8862105f0b2a11732f0ab7f7f34d07bec282d01441cc202c0968fb5a7b4f669` |
| `meta/_journal.json` (29 entries; the last is `0028_v2_resume_and_history`, `when` 1797200000000) | `c61a1ad7a47a4248ad9d8142c0a7a01d3ba913bf5f4ec85d8b44211a43d27184` |
| `0024_v2_foundations.sql` | `ed142241b7a12394480858e7ad027fcef33b7d608d4045b2b6d253a83708e00e` |
| `0025_v2_pilot.sql` | `76d5bdb2a2afc65c758778f637071670d4e365deb6137f30ccc406e01058eeb0` |
| `0026_v2_release.sql` | `cfd6a59128d79508d48f7f3c8c60bacdb9824c7fd79bbd38c55e16d05526d147` |
| `0027_v2_calendar_learning_days.sql` | `234eded089abcbc3331e6431fc95eb5c6053199c994d2ad96905a48a48b92fab` |
| `0028_v2_resume_and_history.sql` (equal to the literal in `rollback-0028.sql`) | `3d778a768ba19e01b9bbee36a555dc1165b8ed26b22bb922d16b80c820bd44e9` |
| `meta/0028_snapshot.json` | `811e304d1322ba5f227467818d8bd3655c44069c9107255bdf6b78763e62d36a` |
| `docs/v2-phase07b1/enrollment/rollback-0028.sql` (emergency down script) | `da3628d4e8fe72d673d7cc76df41224e9ef696b7710ae329693b4421b5143d36` |
| `docs/v2-phase06/rollback-0027.sql` | `d12c3f64fb44f649d2b9aefd2d66689f5ba046f3ed74abb8d91a879c29e0f103` |
| `deploy/ovh/db/provision-teka-production.sql` | `c4472871bc3a63a35c4fac8c4b95f304ffda187e374cf87c8cb2ac816d0368d5` |
| `deploy/ovh/compose.production.yaml` (equals the installed V1 Compose SHA `51150d3d…` recorded in `ref/attested-v1.json`) | `51150d3dadbab3c364b1a59da559eddee999faf583d6310043a6891b35731ebd` |
| `scripts/db/production/run.ts` / `run-lib.ts` | `5863a60c…cd93` / `40b4ccc4…007d` |
| `scripts/v2/media-backup/teka_media_backup.py` (at fed6462) | `dd8972a84f027d9669a6dd1c9cb6bab706e672739dc2b02250f62222a78df3f0` |
| Candidate web image `teka-p06c-rh-web:fed6462b144c` (linux/amd64, revision label = commit) | `sha256:6ee0de76317b56b8b07e228b8a4dc25edff4a82692c0ea15fa0d2deea6337ab3` |
| Candidate production migrator / operator image `teka-p06c-rh-operator:fed6462b144c` (linux/amd64) | `sha256:b7b478b30eaa3a2fb3bc632127e298276a68e657edf9a7674b2c001b716e667c` |
| Exact V1 rollback image (release `17d3b785…`, linux/amd64) | `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d` (OCI archive `d297b05f…e2143`, re-hashed) |

The local image IDs are **not** production artifacts. A production release is built by the existing release workflow
(GitHub candidate artifact, signed offline record, `teka-release.sh`). This rehearsal only shows that the exact tree
builds and behaves. (Historical, 07-C: at that time the expected final tag was `0028_v2_resume_and_history`.
Superseded: the final tree's tag is `0031_v2_not_assessed`, § 1.0 and § 1.1.)

**Placeholders.**

- `0029_<security hardening>` belongs to the security stream; `0030_<superadmin>` belongs to the superadmin stream.
- Neither exists on `fed6462`, so no pin is recorded for them.
- When the coordinator merges them:
  1. rerun § 2 on the merged commit with `TEKA_RB_EXPECT_FINAL_TAG=<last tag>`;
  2. set `TEKA_RH_MIGRATE_STEPS` to the earlier tags;
  3. extend the down-script dispatch in `operator.sh` (`b2_down_<tag>_copy`) and in `head_down` (run.sh), with
     catalog expectations for each new migration's objects. Today only 0027 and 0028 have a reviewed down-script check;
     any other head records `NOT_EXECUTED`.
- (Phase 08) The final tag is fixed at `0031_v2_not_assessed`; `apply-rollback.md` § 2 and § 1.1 below now name it.
  `docs/v2-phase05c/PRODUCTION-RUNBOOK.md` keeps its historical 0026/0027 examples; § 1.1 here is the procedure.

### 1.1 Signed-operator procedure for the 0031 release (Phase 08 correction; nothing here is authorized)

Each **[OWNER]** step needs the owner's explicit written authorization for that step (`DEVELOPMENT_WORKFLOW.md`
§ 0.5). Stop at the first mismatch. Production's recorded state is V1 release `17d3b785` (live since 2026-11-21,
`PROJECT_CONTEXT.md`), migration head `0023_production_purpose`. That head is inferred from the attested V1 proof; no
read-only `verify` of production is on record, so step 3a records it first. The release applies **0024 → 0031: 8
migrations** in one migrator run.

**Order (Phase 08, R04): migrate BEFORE deploying the 07-D.1/08 application.** The V2 migrations are additive and the
running exact V1 image keeps serving on them (V1 readiness reads only the legacy marker, which stays
`0023_production_purpose`). The 07-D.1/08 application needs 0031 (`docs/v2-phase07d1/player/ROLLBACK.md` § 3), and since
Phase 08 (R05) its production readiness also requires one catalog object of each migration 0024–0031
(`src/server/health.ts` `V2_REQUIRED_OBJECTS`): deployed on an unmigrated database it stays NOT ready and the deploy
tool does not accept it. Rehearsed locally: `scripts/v2/phase05c-rehearsal/upgrade.sh` (see
`docs/v2-phase08/readiness/RELEASE-GATES.md` R03/R05/R10). The earlier 07-C order (deploy at step 3, then migrate,
"applied 5") is withdrawn.

| # | Gate / step | Who | Evidence required before going on |
|---|---|---|---|
| G0 | Human gates decided for what is released (`docs/v2-phase08/readiness/RELEASE-GATES.md`; older ids in `docs/v2-phase06/OPEN-GATES.md`); pilot authorization signed | Owner | gate rows closed by the owner |
| G1 | Fresh-context reviews of 0028–0031 and of the final kit/health diff | Claude (fresh session) | review files |
| G2 | Rehearsal rerun on the **final** commit (§ 2 kit with `TEKA_RB_EXPECT_FINAL_TAG=0031_v2_not_assessed`, plus `upgrade.sh`): 0 failed, V1 `EXACT_VERIFIED`, secret scan 0 hits | Claude (local) | `exit-receipt.json`, `SHA256SUMS`, `summary.json` |
| G3 | Candidate built by the release workflow from the same commit; artifact digest recorded; a release mode able to deploy it (R45, `docs/v2-phase08/readiness/RELEASE-MODE-PROPOSAL.md`) | Owner + CI | candidate run, artifact digest |
| 1 | **[OWNER]** Pre-migration encrypted DB snapshot (`systemctl start teka-db-snapshot.service`), object key recorded; `teka_backup_receipt.py validate` prints `RECEIPT VALID`; never between 01:45 and 02:15 UTC | Owner | snapshot line + receipt |
| 2 | **[OWNER]** Media byte check (MEDIA-BACKUP.md § 5 items 1–3). Before the first V2 media exist: record "no V2 media yet" | Owner | compare exit 0, or the note |
| 3a | **[OWNER]** `teka-dbops.sh … migrator <sha> -- verify` (read-only): records production's journal count (expected 24) | Owner | `verify ok: 24 migration(s) recorded` |
| 3b | **[OWNER]** `… -- migrate --backup-sha256=<ciphertext sha of step 1> --expect-final-tag 0031_v2_not_assessed`. Expect `target 0031_v2_not_assessed: 8 pending (0024_v2_foundations, …, 0031_v2_not_assessed)` and `migrate ok: applied 8, 32 recorded`. V1 keeps serving during and after | Owner | migrator output |
| 4 | **[OWNER]** `… -- verify` again (v2-final facts strict, 0030/0031 journal identities): `verify ok: 32 migration(s) recorded`; V1 readiness still 200 | Owner | output |
| 5 | **[OWNER]** Deploy the candidate web image with V2 switched off (`teka-release.sh`); readiness 200 (requires the sealed DB, the legacy marker AND every 0024–0031 object) | Owner | release record |
| 6 | **[OWNER, signed]** Calendar, publication (`scripts/operator/v2-release.ts --production`, Ed25519 approval with the pinned owner key, approval file ≤ 64 KiB, ≤ 512 digests), invitations (≤ 5 households), `switches read-only`, then `on` | Owner | signed approvals, receipts |
| 7 | **[OWNER]** Post-publication media backup with `--required-digests`; off-site copy; record `snapshotSha256` out of band | Owner | heartbeat body / release record |
| R | Rollback: `switches off` (emergency, no envelope); application rollback to the exact V1 image `sha256:f3000c6b…` with `teka-release.sh rollback`. The DB stays forward at 0031 (additive; the exact V1 image serves a 0031 database holding V2 learner rows: `upgrade.sh` R10 steps). DB tooling keeps the newer migrator. **The rollback preflight (`scripts/v2/rollback-preflight.ts`) is needed only for an application rollback to a 07-C build; production never ran 07-C or 07-D, so it is NOT part of the V1 rollback** (R09; no production entry point exists for it). Down scripts only on an explicit owner decision, as `teka_migrator`, in order **0031 → 0030 → 0029 → 0028 → 0027** (files in § 1.0); `rollback-0031.sql` refuses while not-assessed records exist, `rollback-0030.sql` drops the Superadmin schema (data loss flagged by the rehearsal). No down script exists for 0026, 0025 or 0024. A full undo is a restore of the step-1 dump, which loses every V1 and V2 write since the snapshot (owner disaster-recovery decision). ON DELETE CASCADE paths from `public.household` / `child_profile` into V2 learner tables: see `docs/v2-phase05b/ops/apply-rollback.md` § 2 | Owner | § 2 B2 rows; `upgrade.sh` summary |

No signing key was used. The rehearsal signs with throw-away Ed25519 keys inside disposable rigs only.

## 2. Production-shaped rehearsal with the exact V1 image (PASSED, local)

Kit changes, commit `864a3d5` (`scripts/v2/phase05c-rehearsal/`):

- `run.sh`:
  - `TEKA_RH_MIGRATE_STEPS`: a stepwise forward migration, with a fingerprint, a V1-subset check and a learner check
    after each step;
  - `head_0028_contract`: owner `teka_migrator`, SECURITY DEFINER, pinned `search_path`, EXECUTE for `teka_app` only and
    not PUBLIC, the history policy present; as `teka_app`, `edition_event` gives 0 rows and an unknown id answers NULL
    while the gate is closed;
  - a media-tool backup and restore stage with `teka_media_backup.py`: an encrypted repository, the DB dump bound to the
    same snapshot, required digests = the 2 approved manifests, deep verify, a wrong pinned SHA refused, an off-site
    shaped copy (no `tmp/`, no `.lock`) restored after total loss and compared with the tar restore;
  - `TEKA_RH_DOWN_SCRIPT`: the head's down script; refused for a superuser; run as `teka_migrator`; catalog check; all
    rows kept; a second run refused; forward re-apply (`applied 1`); journal equal to the migrated journal; rows kept;
    0028 contract again; strict least privilege.
- `operator.sh`: the B2 down-script check dispatches on the head tag (new `b2_down_0028_copy`).
- `candidate.sh`: records the 0028 down script, the media tool, the steps and the down script.

Command (nohup, receipt):

```sh
TEKA_RB_EXPECT_FINAL_TAG=0028_v2_resume_and_history TEKA_RH_MIGRATE_STEPS="0026_v2_release 0027_v2_calendar_learning_days" \
TEKA_RH_DOWN_SCRIPT=docs/v2-phase07b1/enrollment/rollback-0028.sql \
  nohup bash scripts/v2/phase05c-rehearsal/candidate.sh fed6462 --out <new dir> > <new dir>.driver.log 2>&1 &
```

Run `…/phase07c/ops/rehearsal-0028-fed6462-r1/`. Receipt `exit-receipt.json`: exit 0. Duration 16:15–16:24Z. Secret
scan: 47 secrets checked, 0 hits. `SHA256SUMS` (205 files) has SHA-256 `5aac1911…56a6`.

| Rig | Verdict | Steps PASS / FAIL | Not executed (structural, as in 06-C) |
|---|---|---|---|
| `run`: V1 at 0023 with real learner rows → backup A → **0023→0026→0027→0028** stepwise → signed release ops, learner V2, emergency off → backup B + media tool → total loss → restore → point A → **0028 down + re-apply** | PASS_WITH_BLOCKERS | 105 / 0 | `v1_rollback_exact_image` (covered by smoke) |
| `smoke`: exact V1 image `sha256:f3000c6b…` on a production-provisioned, sealed DB migrated by the candidate production migrator to 0028 | PASS_WITH_BLOCKERS | 30 / 0 | `v2_progress_replay` (V1 has no V2 routes) |
| `operator`: signed operator sequence (pty, pinned key, 10 negative guards), then B2: rollback tooling, backup, restore, wrong/later tag refused, tampered digests refused, **0028 down script on the restored copy**, forward redeploy | PASS_WITH_BLOCKERS | 67 / 0 | `b2_exact_v1_migrator_refusal` (V1 migrator image not archived) |

Facts shown:

- **Data integrity.** At every step (0026, 0027, 0028) the V1 relations stay a strict subset with identical rows and
  digests. The learner V1 relations are identical from before deployment to point A. After restore they equal backup B.
- **Down + re-apply.** The 0028 down + re-apply keeps every row (fingerprints equal), leaves journal 28 / head 0027
  after down, and gives a journal equal to the migrated one after re-apply.
- **Media.** The media-tool restore is byte-identical to the tar restore, passes the app's `verify-store`, and the
  restored DB dump SHA equals the dump taken at backup.
- **Least privilege.** `facts_v2`, `facts_restored` and `facts_reapplied` are strict with no tolerated issue. The 0028
  function is not PUBLIC-executable. `teka_app` sees 0 `edition_event` rows. Note: `teka_app` does hold a table-level
  SELECT privilege on `edition_event`; RLS hides the rows. That is the 07-B design, unchanged.
- **Fail-closed.** All of these are refused:
  - the down script as superuser, and a second run of it;
  - wrong and later `--expect-final-tag`;
  - a changed applied digest, and a changed head digest;
  - a wrong `--expect-snapshot-sha256`;
  - the 10 operator negative guards.
- **Timing.** RTO 12,331 ms and RPO window 2,093 ms. These are fixture timings, not production figures.

Not covered: real Compose and `teka-release.sh` locking, Traefik, Cloudflare, WireGuard, mail, production volume and
timing; amd64 images under emulation; a V1 image serving a DB with V2 learner rows (the smoke DB has none, as in 06-C).

## 3. Off-site media backup (owner decision 14): built and tested in a Linux/systemd lab

### 3.1 What was written

- `scripts/v2/media-backup/teka_media_offsite.py` (standard library), commands `push | check | pull`:
  - **Copy set.** Copies only `config.json`, `objects/`, `orphans/`, `index/`, then `snapshots/` last, so a snapshot
    never arrives before its objects. `tmp/`, `.lock` and anything else are never copied. A plaintext repository is
    refused (`repo_not_encrypted`).
  - **Locking.** It takes the repository `.lock` shared, read-only, so it never copies during a backup.
  - **No overwrite or delete.**
    - Directory destination: write to `.incoming/` + fsync + `link()`; a partial copy can never appear under a final
      name, and leftovers are swept on the next run.
    - S3 destination: `aws s3api put-object` with Content-MD5 and `x-amz-meta-sha256`, optional per-object COMPLIANCE
      retention, then HEAD must report the same size and digest. With `--retain-days N`, `get-object-retention` must
      then report COMPLIANCE until at least N − 1 days from now, else `object_lock_missing` (and later snapshots are
      held back).
  - **Scale (fix of review MAJOR-2, 2026-12-08).** Each run lists the destination once (`aws s3 ls --recursive`,
    paginated by the CLI; `s3api list-objects-v2` stays avoided, OVH handoff § 12). A file already in the ledger whose
    local SHA-256 and listed size are unchanged costs no aws call. A new file costs HEAD (never overwrite) + PUT + HEAD
    + `get-object-retention`. So a run with nothing new makes **one** aws call, and the snapshot, still pushed last,
    is reached in O(new files) calls. The source files are still re-hashed locally on every run (`local_changed`).
    Trade-off: a same-size alteration at the destination is no longer seen by `push`; `check` finds it (below).
  - **Version identity (fix of fresh-review M-1 / m-1, 2026-12-08).** The bucket is versioned, so a holder of the write
    credential can put a **new version** under a pushed key with the same size and the original `x-amz-meta-sha256`:
    listing, size and digest metadata all still match. The ledger therefore records the `VersionId` and `ETag` that
    HEAD reported for the verified upload, and `check` compares them on every HEADed object (`remote_new_version`,
    `remote_etag_changed`: failure + alert). `check --rehash N` downloads N objects (rotating window) and re-hashes the
    bytes (`remote_bytes_mismatch`); the weekly unit uses `--full --rehash 16`. A ledger entry is written only once the
    upload's HEAD **and** its retention read-back succeeded.
  - **Third review (M-1, M-2, m-1..m-3, n-1, n-2; 2026-12-08).**
    - *Design assumption, now enforced:* single-part `put-object`, no SSE-KMS/SSE-C (the bucket's SSE-S3 default), so
      the ETag is the MD5 of the body. Verify-after-put requires ETag = MD5 of the local bytes; an ETag that is not 32
      hex (multipart, SSE-KMS) is refused (`etag_not_md5`, exit 3). The ledger stores that local MD5, and `check`
      compares it with the ETag of every HEADed object (`remote_etag_changed`).
    - *Retention requested = retention required.* Before each upload a `pending` ledger record stores the requested
      `retainUntil`. The read-back must reach it (1 day slack), else `object_lock_short`, and no ledger entry is written.
    - *Adoption* (an object present but unrecorded, e.g. after a crash or a failed lock read-back) uses ONE HEAD for
      both comparison and identity, and requires size + `x-amz-meta-sha256` **and ETag = local MD5**, plus a retention
      reaching the pending request (without one: `--retain-days` from now). A forged same-size version is
      `remote_conflict`; a provider that caps retention never gets adopted, so snapshots stay held back.
    - `check --expect-object-lock`: a retention shorter than the entry's `retainUntil` (or, for an entry without one,
      `--min-retain-days` from its push time) is `object_lock_short`, a failure even when already expired. Only an
      object whose retention reached what was required and has since run out is the `object_lock_expired` notice.
    - `check --ledger` also reports objects listed at the destination but absent from the ledger
      (`remote_not_in_ledger`).
    - A ledger-known object missing at the destination is uploaded again and reported as a **problem**
      (`remote_missing_reuploaded`, exit 1, alert). It does not hold back that run's snapshot, because the file is
      present again.
    - `pull --ledger` iterates the ledger names as well as the listing and fetches each by its recorded VersionId, so a
      key hidden by a delete marker is still restored. A failed fetch is `remote_missing`.
    - `--rehash` windows advance by one per **week** by default (`--rehash-rotation`); a day index advanced 7 windows
      per weekly run and could cycle over a subset.
    - *Pre-fix ledgers (n-2):* entries written before these fixes lack `versionId`, `etag`, `md5` and `retainUntil`, so
      those comparisons are skipped for them (`--min-retain-days` still applies). Nothing was ever pushed to
      production, so no such ledger exists outside the labs.
  - **Ledger.** An append-only JSON-lines ledger reports `local_changed` (tampering with the append-only source) and
    `remote_conflict`. While a problem exists, new snapshots are held back.
  - **Commands.**
    - `check --ledger` uses the same single listing: every pushed file must be listed with its recorded size. Then it
      HEADs a **rotating sample** (`--sample N`, default 64; the window moves by N each UTC day, so every object is
      HEADed at least every ⌈files / N⌉ days): digest present and equal to the ledger. With `--expect-object-lock`
      it also reads each sampled object's retention: missing or not COMPLIANCE → `object_lock_missing` (failure);
      COMPLIANCE whose date has passed → `object_lock_expired` **notice** (expected under the 400-day policy for old
      objects, not a failure). `--full` HEADs every object: the weekly `teka-v2-media-offsite-check.timer`.
    - `pull --expect-snapshot-sha256 H [--ledger FILE]` (the pin is now **required**; with the source's push ledger
      each file is fetched at its recorded `VersionId` and must hash to the recorded SHA-256, so a restore gets the
      pushed, locked version even if a newer version was put since) downloads into a new directory and re-hashes each file
      against its recorded digest. An S3 object with no or an invalid `x-amz-meta-sha256` is refused
      (`remote_no_digest`, file kept aside as `.corrupt`), and one pulled snapshot must hash to H
      (`expected_snapshot_not_found` otherwise); the result names that snapshot. Then the owner procedure § 3.1.1.
  - **Safety.** Credentials only from a file (systemd credential); environment keys are refused. HTTPS endpoint only.
    One JSON line per run. Exit codes 0 / 1 / 2 / 3 / 4.
- `scripts/v2/media-backup/tests/test_offsite.py`: 40 tests (7 more for the third review: short lock never adopted, short lock on a recorded object, forged unrecorded version never adopted, `etag_not_md5`, local MD5 in the ledger, `remote_not_in_ledger`, pull of a key hidden from the listing); before that 33 tests (12 added by the first 2026-12-08 review fix, which count
  aws invocations from the stand-in's `calls.log`; 5 by the fresh-review fix: version/ETag recorded, replaced version
  detected and restored by version, `--rehash`, missing lock never recorded, re-upload warning). The stand-in now
  models a versioned bucket (VersionId per put, `--version-id` on HEAD/GET, ETag computed from the current bytes). `tests/fake_aws.py` is an S3 **stand-in**, not OVHcloud; it now also
  answers `get-object-retention` and can drop lock headers (`FAKE_S3_DROP_LOCK`). Full media-backup suite on the
  macOS host (Python 3.9.6): **108 tests OK** (after the third review; 101 before) (`python3 -I -W error -m unittest discover -s
  scripts/v2/media-backup/tests`).
- `docs/v2-phase07c/ops/systemd/`. **This supersedes `docs/v2-phase07b/ops/systemd/`**, whose `ExecStart='exec … >
  new && mv …'` never ran the `mv`: the `exec` replaces the shell. So `last-run.json` was never written and the
  heartbeat could never succeed. The lab found it.
  - `teka-v2-media-backup.service` / `.timer`: the dedicated user `teka-media-backup`, no network, `IPAddressDeny=any`,
    `PrivateUsers`, `~@privileged @resources`. `OnSuccess=` starts the heartbeat **and** the off-site copy.
  - `teka-v2-media-offsite.service`: reads the repository read-only, no access to the media root, credentials via
    `LoadCredential`, network for HTTPS only. Its `ExecStartPost` checks the destination against the ledger (one
    listing + a 64-object rotating sample with retention reads).
  - `teka-v2-media-offsite-check.service` / `.timer` (weekly, Sunday 12:00 UTC): the same check with `--full`, no
    access to the repository or the media root, waits up to 6 h for a running push's ledger lock; failure → the
    off-site job's alert.
  - `teka-v2-media-heartbeat@.service` / `teka-v2-media-alert@.service` (templates per job). `notify.sh` takes the URL
    from a credential and passes it to curl on stdin, never in argv. The heartbeat body is `{snapshot, snapshotSha256}`,
    the out-of-band record.
  - `media-offsite.env.example`: non-secret destination arguments. Both argument lines pass `--aws-profile
    ovh-media`, so the credentials file must contain exactly the section `[ovh-media]` (as the lab writes it).
- **Repository ownership.**
  - The repository is `/srv/tootiye/backup/teka-media-backup/teka-v2-media`. Its parent is owned by
    `teka-media-backup` with mode 0700, because the tool's atomic first-run init needs a writable parent.
  - The media root stays `root:1000` 0750/0440. It is readable by the backup user only through a POSIX ACL
    (`setfacl -m u:teka-media-backup:rx` plus the default ACL), not through group 1000.
- **Retention (proposal).**
  - Off-site objects get COMPLIANCE retention of 400 days at upload.
  - No lifecycle expiry on `media/teka-v2/`: media objects stay as long as any DB dump or the live DB can reference
    them, i.e. never during the pilot year (≈ 2–2.5 GiB/year).
  - Non-current versions expire after 1 day (none are expected: the tool never overwrites).
  - Partitioning by academic year (owner decision 12): one prefix per year, e.g. `media/teka-v2/2026-2027/`. This needs
    no tool change (prefix argument). A closed year's prefix keeps its retention and is never pruned while history can
    reach it.
- **Encryption.** Media and DB-dump objects are age-encrypted before they leave the host, with the same recipient as
  the DB backups or a dedicated one (owner choice). The identity never sits on the VPS. Metadata (snapshots, indexes)
  is plaintext JSON of digests, sizes and names: no personal data.

### 3.1.1 Owner off-site restore procedure (the Mac; every step pinned)

`H` is the `snapshotSha256` recorded **out of band** (heartbeat body / release record), never read from the bucket.

1. Copy the push ledger `/var/lib/teka-v2-media-offsite/ledger.jsonl` from the WEB VPS (no secret: names, sizes,
   digests, version ids). Then `python3 -I teka_media_offsite.py pull --s3-bucket … --s3-prefix … --s3-endpoint …
   --aws-profile ovh-media --to NEWDIR --expect-snapshot-sha256 H --ledger LEDGER` → exit 0 (without the ledger, if
   the WEB VPS is lost, the pull takes the current versions; any replaced one then fails its digest or the pinned
   verify); note `snapshot` (the name whose bytes hash to H). Any problem
   (`remote_digest_mismatch`, `remote_no_digest`, `expected_snapshot_not_found`) stops the restore.
2. `python3 -I teka_media_backup.py verify --repo NEWDIR --snapshot NAME --deep --identity KEY
   --expect-snapshot-sha256 H` → exit 0.
3. `python3 -I teka_media_backup.py restore --repo NEWDIR --snapshot NAME --target NEWTREE --identity KEY
   --expect-snapshot-sha256 H`, then `compare … --snapshot NAME --tree NEWTREE --expect-snapshot-sha256 H`.

Never run `verify`, `restore` or `compare` on a pulled copy without `--expect-snapshot-sha256 H`.

### 3.2 Lab: Ubuntu 26.04, systemd 259 as PID 1, Python 3.14.4, age 1.2.1, rsync 3.5.2, rclone 1.60.1 (arm64)

The lab is `docs/v2-phase07c/ops/lab/{Dockerfile,run-lab.sh,lab-tests.sh}`: one disposable `--privileged
--network none` container, removed at the end. Lab deviations are listed in `deviations.txt`:

- the fake aws stand-in;
- a local stub HTTP endpoint for heartbeats;
- a `ReadWritePaths` drop-in for the stand-in.

Rerun with the Phase 07-D tool (Phase 07-D.1 release stream, 2026-12-09). Evidence:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/release/`.
- `systemd-lab-r8-unchanged-9751441/`: the unchanged 07-C lab on the 07-D tool, **78/80**.
  - Both failures are in `offsite_pull_by_ledger_versions`. The cause is a 07-D change to the S3 **stand-in**, not to the
    tool: the current version of a key is now `<key>` itself.
  - So the lab's in-place byte flip now corrupts the only pushed version of that object.
  - Before, the stand-in kept a separate pristine copy, so the ledger pull passed although the object was corrupt.
- Commit `36a04df`: the ledger pull must now flag exactly that object (`remote_digest_mismatch`), then pass once the
  object is repaired.
- Test fix: `forged_metadata_caught_by_pinned_verify` passed for the wrong reason in r6 and r7. It used `--snapshot all`
  with a pin, which is refused as `usage`. It now pins `latest` and requires `object_altered` on the forged object.
- 24 new steps cover the 07-D behaviours (concurrent re-put same/forge, `pull --ledger` skip/attention, NOTE-3 refusal,
  unversioned `put_no_version_id`/`adopt_no_version_id`, `s3_put_unparseable`).
- Result: r10 (`36a04df`) **104/104**.
- **Incident:** the privileged lab's `systemd-binfmt.service` cleared the Docker Desktop VM's binfmt handlers. That
  removed **Rosetta amd64** from about 09:04 UTC: amd64 builds and containers now fail with `exec format error`.
  Rehearsal r6 failed on this.
  - Fix (`2fa882d`): the unit and the binfmt_misc mount/automount are masked in the lab image, and a lab step asserts it.
  - Result: r11 **105/105**, with the binfmt entries identical before and after the run (`binfmt/`).
  - **Rosetta is still missing.** Restoring it needs a Docker Desktop restart, which also restarts `:3006` (owner, §0.5).

Rerun after the third-review fix (commit `e1bc175`): `…/phase07c/ops/systemd-lab-r7-review3-e1bc175/`: `exit` =
`lab exit=0`, **80/80 PASS** (same steps as r6, with `--min-retain-days 400` in the check arguments). The short-lock,
forged-adoption, `etag_not_md5`, `remote_not_in_ledger` and hidden-key pull cases are covered by unit tests only, not
by lab steps.

Rerun after the fresh-review fix (commit `b035472`): `…/phase07c/ops/systemd-lab-r6-review2-b035472/`: `exit` =
`lab exit=0`, **80/80 PASS**. New steps: the plain byte flip fails the daily unit (`remote_etag_changed`, alert); a
new version with the original size and metadata fails the weekly full-check unit (`remote_new_version`); a pull with
the copied ledger fetches the pushed versions and passes the pinned deep verify.

Rerun after the 2026-12-08 review fix (commit `67ea277`, branch `claude/v2-p07c-ops-fix`):
`…/phase07c/ops/systemd-lab-r5-opsfix-67ea277/`: `exit` = `lab exit=0`, **73/73 PASS**. New steps: the env file
passes `--aws-profile ovh-media` on both lines and the credentials section is `[ovh-media]`; the profile reaches the
aws calls; `get-object-retention` is read back; a push with nothing new makes **1** aws call; the weekly full-check
unit succeeds, then fails and alerts on forged metadata; an unpinned `pull` is refused (exit 2); a pull whose pinned
snapshot was removed fails (`expected_snapshot_not_found`). `offsite-check` exposure 1.2 OK. Limit: the lab copy has
only 11–14 files, below the 64-object sample, so the daily unit's sample covered every file there; the rotation
itself is proven only by the unit tests (`test_rotation_covers_every_file_and_full_check_finds_forged_digest`).

Previous run `…/phase07c/ops/systemd-lab-r4/`: `exit` = `lab exit=0`, **62/62 PASS** (`steps.tsv`), before the fix. Runs r1–r3 are kept:

- r1: 12 failures. Two were real: the `exec … && mv` heartbeat bug, and no D-Bus for `systemd-run`. The rest were test
  flaws.
- r2: 6 failures. A run in the same second as the init is refused (`stamp_not_newer`); this is an operational note.
- r3: 61/61 passed, but one step's `tee /dev/stderr` truncated `steps.log`.

| Area | Result |
|---|---|
| `systemd-analyze verify` (all units) | exit 0 |
| `systemd-analyze security` exposure | backup **0.2 SAFE**; off-site **1.2 OK**; heartbeat@ 1.5 OK; alert@ 1.5 OK (`security-*.txt`, offline JSON) |
| MemoryDenyWriteExecute + `SystemCallFilter=@system-service ~@privileged @resources` | python3 + age **work**: deep verify with age decrypt, and age encrypt, inside the backup unit's sandbox. The negative controls prove both are enforced: a W+X `mmap` gets EACCES; `sched_setaffinity` gets EPERM under the filter (allowed without it). The backup unit itself ran age under them |
| Timer path | the unit never creates a repository (fails, and the alert fires); owner init as `teka-media-backup`; the unit succeeds → heartbeat with `snapshotSha256` → off-site copy → off-site heartbeat with the **same** SHA; COMPLIANCE retention on every put; no URL in the journal |
| Failure → alert | recipients drift (`recipients_mismatch`) → unit failed, `/fail` alert, no heartbeat |
| Interrupted write | backup SIGKILLed mid-run (tmp in use, unit activating) → Result `signal`, alert, off-site NOT started; rerun OK; deep verify of all 3 snapshots OK |
| Interrupted copy | rsync killed (default, and `--partial --inplace`) and rclone killed: each partial copy **fails** the pinned verify; a rerun completes and passes. **rclone copies in parallel and had published a snapshot whose object was still incomplete** (`object_altered`); rsync, by alphabetical luck, had not reached `snapshots/`. Our tool orders snapshots last |
| Tampered / incomplete destination | r1–r4 (correction 2026-12-08): a byte flipped → pull `remote_digest_mismatch`; the unit's check failed only **after** the metadata was also forged. The earlier claim that the plain byte flip failed the unit's ledger check was wrong: that check compared size + metadata only. Since r6 the plain byte flip fails the daily unit by itself (`remote_etag_changed`, alert), and a new version with the original metadata fails the weekly full check (`remote_new_version`); a pull with the ledger fetches the pushed versions and passes the pinned deep verify. Bytes and metadata both forged → caught by the pinned `verify --expect-snapshot-sha256`. Newest snapshot removed → pull `expected_snapshot_not_found`, pinned verify refused |
| Off-site restore (owner procedure) | pull → deep verify pinned → restore pinned → `diff -r` with the live root and `compare`: all exit 0 |
| Least privilege | repo parent 0700, owned by the backup user; another user cannot list it; the backup user cannot write the media root; the off-site sandbox cannot write the repository or read the media root |

**Finding (documented):** `teka_media_backup.py verify --snapshot all` on a copy with **no** snapshot exits 0 (nothing
to check). Lab step `unpinned_verify_of_empty_copy_passes_finding`. The restore procedure therefore always pins the
snapshot, and since the 2026-12-08 fix `pull` itself refuses to run without `--expect-snapshot-sha256`. An unpinned
"verify OK" on a pulled copy proves nothing.

Not verified: amd64 (production architecture) under systemd. Real OVH S3 (`aws` CLI v2 under MDWE untested; Content-MD5,
per-object COMPLIANCE retention, `get-object-retention` output and error strings, `aws s3 ls` pagination at scale, and
HEAD metadata on OVH not observed). Timing at production size (thousands of objects) not measured: the call-count bound
is proven with the stand-in only. The real Better Stack endpoint. Docker Desktop's
LinuxKit kernel, not Ubuntu's.

## 4. Reuse of existing OVHcloud backup infrastructure (documentation only)

The sources are:

- the repo docs `deploy/ovh/backup/{README,RECOVERY_RUNBOOK}.md` (§ 12.2);
- the OVH handoff `migration_ovhcloud/docs/handoffs/OVHCLOUD_BACKUP_AND_DISASTER_RECOVERY_HANDOFF_FOR_TEKA_EDU.md`
  (live read 2026-11-20);
- public OVHcloud pages read on 2026-12-08: www.ovhcloud.com/en/vps/, /en/vps/options/, docs.ovhcloud.com guides
  "using-automated-backups-on-a-vps" (updated 2026-12-04) and "s3-identity-and-access-management" (updated 2026-11-05),
  and /en/public-cloud/object-storage/.

| Option | What exists | Fits the media backup? | Extra recurring cost |
|---|---|---|---|
| **A. Existing Object Storage bucket** `ovh-vps-db-backups-2026` (eu-west-par; versioning on; Object Lock GOVERNANCE 30 d default; SSE; no lifecycle; already used by the WordPress jobs and the Teka DB snapshot job) | yes, documented live | **Yes: recommended.** New prefix `media/teka-v2/`, copy only, COMPLIANCE per object | Storage of ≈ 2–2.5 GiB/year plus the 400-day retention. Object Storage is pay-per-use, so this is an **increment on an existing pay-per-use service, not zero**. The public page advertises no egress fees; the per-GB rate was **not read** (price page truncated) |
| B. VPS "automated backup" | The public guide says one daily automated backup is included free; the VPS page speaks of a rolling 7 days. The pages conflict (24 h vs 7 d). Replicated 3× **within the same datacentre**. Whole-VPS restore, or mount as a disk. Premium (7 days) "from $1.40/month" | **Not a substitute.** Same datacentre, short retention, no MH-2 byte checks, no out-of-band digest; restoring it overwrites the whole WEB VPS (FootRDC and the others too). Useful only as an extra layer | Included tier free if the owner's WEB VPS plan has it (unknown) |
| C. VPS snapshot | Paid option "from $0.40/month", manual | No (manual, same infrastructure) | yes |
| D. DB VPS pulls over the existing forced-command SSH and uploads with the existing profile | `ovh-media-export` forced command exists for the WordPress uploads | Possible fallback without a new S3 user, but it widens the forced-command list (owner approval) and gives the DB VPS root a read path into the Teka repository | none |

What the owner would have to confirm, from the OVH Control Panel (no agent logs in):

1. Option A is acceptable, including the small per-GB Object Storage charge for ≈ 2.5 GiB/year. Read the actual
   rate and the current billed storage of the bucket; the handoff notes non-current versions may already make it much
   larger than the visible 22 GB.
2. Create a **new S3 user** for Teka media, with an explicit policy: PutObject, GetObject, HeadObject, ListBucket,
   PutObjectRetention and GetObjectRetention (the tool sets COMPLIANCE at upload and reads it back) on
   `ovh-vps-db-backups-2026/media/teka-v2/*` only; an explicit **Deny** of DeleteObject, DeleteObjectVersion and
   BypassGovernanceRetention (the public IAM guide says implicit deny does not bind the bucket owner, so an explicit
   Deny is needed). Install its key as `/etc/teka-edu-ops/media-offsite-aws-credentials` (root 0600) on the WEB VPS, under the section
   `[ovh-media]` (the profile both units pass with `--aws-profile ovh-media`).
   Whether OVH honours prefix-scoped policies for this bucket's region is in the public guide; confirm it with a test
   PUT outside the prefix, which must be refused.
3. Install an `aws` CLI on the WEB VPS by the same method as on the DB VPS, or approve option D instead.
4. Retention: COMPLIANCE 400 days (irreversible once set) or GOVERNANCE. Add the lifecycle rule for non-current
   versions **merged** into the existing configuration (a put replaces the whole configuration).
5. The age recipient: the same as the DB backups, or a dedicated one. A second offline copy of the identity (handoff
   risk R, still open).
6. Two Better Stack heartbeats (`teka-v2-media-backup` daily, `teka-v2-media-offsite` daily), with URLs in
   `/etc/teka-edu-ops/<job>-heartbeat.url` and `-alert.url`.
7. Whether the WEB VPS plan includes the free daily automated backup (option B), as an extra layer only.

## 5. Resources under 0.75 vCPU / 512 MiB with 512 manifests

Script: `docs/v2-phase07c/ops/scripts/bench-limits.ts`. It uses the app's own `media.ts` and `release-lib.ts`, and the
07-B.1 generator shape: 1,300 entries per manifest, 60 % carried. It ran in the candidate tools image
(`teka-p06c-rh-tools:fed6462b144c`, Node v24.22.3, linux/arm64) with these limits:

- `--cpus 0.75 --memory 512m --memory-swap 512m --pids-limit 256`;
- read-only root, user 1000, no network;
- the store mounted read-only.

V8 sized its heap limit to **259 MiB** from the cgroup. Raw results: `…/phase07c/ops/resources/*.json`, `exit`.

| Path | Outcome | Memory (anon = process; file = reclaimable page cache of the store) |
|---|---|---|
| **Production: canonical per-edition** loads over all 512 digests × 3 rounds (every load a different manifest: the worst case for the LRU of 64) | exit 0, every load ok; median 8.4 ms, p95 95 ms at 0.75 CPU | baseline anon 80.8 MiB → **165 MiB** stable over 3 rounds (heap 70–74 MiB); cgroup current 362 MiB / peak 368 MiB, of which 188 MiB file cache |
| Release tool `verifyManifestStore` of 512 (operator container) | exit 0, 9.5 s | anon 108 MiB; cgroup 305 MiB incl. 188 MiB cache |
| Preview-style fixture store, 120 manifests | exit 0, cold 3.6 s | anon 234 MiB, heap 147 MiB |
| **Preview-style fixture store, 256 and 512 manifests** | **exit 134: V8 "JavaScript heap out of memory"** (not a cgroup OOM) | heap limit 259 MiB reached |

Reading:

1. **Production path at the 512 ceiling: no memory problem by itself.**
   - The LRU caps the parsed manifests at 64, giving about +85 MiB anon worst case. That is more than the 07-B.1
     estimate of "≤ 45 MiB": a 1,300-entry parsed index costs about 1.3 MiB here.
   - Memory is flat from round 1 to round 3, so it does not grow with N.
   - The cgroup figure includes reclaimable page cache. That cache is reclaimed under pressure and is not an OOM risk.
   - Added to the measured application peak of 218 MiB at 10 children (CAPACITY-DECISION § 1), the worst case is
     ≈ 303 MiB anon. That is under the 435 MiB (85 %) gate, but it is an **estimate, not a joint measurement**.
   - Heap: with Next's own heap plus up to about 55 MiB of parsed manifests against the 259 MiB V8 limit, the joint
     peak was not measured.
2. **The fixture (preview) store does not fit 512 MiB beyond roughly 120–250 manifests.** V8 aborts the process. This
   path is disabled in production (`TEKA_ENV=production`), so it only affects local previews. It is a real limit of
   "512 accepted" for the preview, so the preview should stay far below it.
3. **Partitioning by academic year (owner decision 12).**
   - Keep the per-request rule (one approved manifest per edition).
   - Each academic year gets its own release-media root, `…/media/v2-release/<yyyy-yyyy>/<digest>/`, and its own
     approval digest list, so the 512 ceiling and `verifyManifestStore` apply per year.
   - The backup repository and the off-site prefix follow the same partition (`media/teka-v2/<yyyy-yyyy>/`).
   - A closed year's root stays read-only and backed up forever (MH-2); history routes resolve through the edition's
     own approval row, so no cross-year index is needed.
   - The preview's fixture store should list only the current year.
   - Not implemented. This is a documented design for the owner's later decision.

## 6. Owner actions genuinely required (none taken)

1. Authorize, or not, each production step of § 1.1 (migration 0024–0028 and later, signed publication, activation).
2. The § 4 confirmations: the bucket and its cost, the new prefix-scoped S3 user with explicit Deny, the aws CLI on
   WEB, retention mode, the age recipient, the heartbeats.
3. Installing the § 3 units and tools on the WEB VPS (user, ACL, repository init with `--encrypt-to`), then a first
   production off-site restore drill on the Mac, pinned by the out-of-band `snapshotSha256`.
4. The academic-year partitioning decision (§ 5.3) before a second school year starts.
