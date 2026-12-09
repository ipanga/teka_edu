# Phase 08: staged rollout and rollback plan, first V2 production release (draft, 2026-12-09)

**Nothing in this plan is authorized.**
- Each step marked **[OWNER-AUTH]** is a production action. Each one needs the owner's explicit authorization for that
  specific action (`docs/DEVELOPMENT_WORKFLOW.md` §0.5).
- Gate IDs (R…) refer to `RELEASE-GATES.md`.
- Every command below is quoted from an existing runbook, and its source is cited. This plan adds no new production
  tooling.

**Production state as recorded (not observed by this stream):**
- V1 has been live at edu.tootiye.com since 2026-11-21, release `17d3b785` (`PROJECT_CONTEXT.md:19`).
- The migration head is `0023_production_purpose` (`docs/v2-phase07c/ops/README.md:56-57`).
- The purpose class is `canonical_production` (`deploy/ovh/PRODUCTION_PURPOSE.md`).
- The exact V1 rollback image is `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d`.
- V2 is disabled. Migrations 0024 to 0031 (8 of them) are not in production.
- Caveat: "0023" is inferred from the V1 release proof. Step 3a records it read-only.

**Runbook corrections that must land before step 1 (R04):**
- The 07-C ops §1.1 deploys before it migrates (steps 3→4). That contradicts `docs/v2-phase07d1/player/ROLLBACK.md` §3:
  "Never deploy 07-D.1 code on a database without 0031".
- This plan therefore **migrates first**. The 0024–0031 schema is additive: the running V1 image ignores it, as r9
  proved with the exact V1 image at 0031.

## Step 1: verified release candidate and immutable artifacts

**Preconditions:**
- Every NOT MET code or ops gate is closed: R03, R04, R05 (procedure), R09 (note), R10, R44, R45.
- The release subset of lessons is fixed (`EV/phase08/readiness/lessons-318.json` dispositions, accepted by the owner
  and the educator).
- The audio QA policy is decided (R34).

**Claude Code, local:**
- Full chain on the final commit, as in 07-D.1 (`EV/phase07d1/final/chain-07d1.sh`).
- Rehearsal r10+ on that exact tree: `TEKA_RB_EXPECT_FINAL_TAG=0031_v2_not_assessed … nohup bash scripts/v2/phase05c-rehearsal/candidate.sh <sha> --out <new dir>`
  (`docs/v2-phase07c/ops/README.md:98-100`). It must include a local `migrate` of 0023→0031 with the production tool
  (R03) and the V1 image on a database with pilot learner rows (R10).
- Fresh-context review of the final diff.

**Artifacts to fix by hash:**
- The git commit and tag.
- The web image and migrator image built by the **release workflow**. Local image IDs are not artifacts.
- The packages, from `npx tsx scripts/v2/package-builder/cli.ts build --month <m> --rev <reviewed commit> … (--prior-store … | --first-release)`.
  Then `verify --package <dir> --ledger <pins.json>` (`docs/v2-phase07b/ops/PACKAGE-BUILDER.md:16-25`).
- `packageSha256`, `mediaManifestSha256` and the pin ledger.
- Migration journal hashes for 0024–0031 (code pins: `scripts/db/production/production-db.ts:186-235`).
- `SHA256SUMS` over all of the above.

**[OWNER-AUTH] actions:**
1. Push the reviewed commit.
2. Dispatch `release-candidate`, then `release-approval` (`deploy/ovh/RUNBOOK.md:165-168`).
3. Before anything else, resolve **R45**. The first release used `owner_offline_signed`, and "the first-release gate
   makes any later `deploy` impossible in that mode" (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md:218-220`). The
   `github_environment` mode "refuses until it is re-reviewed for rulesets" (`deploy/ovh/RUNBOOK.md:170-178`).

**Verification:**
- `python3 -I deploy/ovh/web/teka_release.py unpack --candidate-zip … --approval-zip … --approval-artifact-digest <sha256:…> --out-dir <new empty dir>`
  (`deploy/ovh/RUNBOOK.md:184-185`).
- The digests equal the recorded ones.

**Abort if:** any check fails; any digest differs; or the tree differs from the rehearsed tree.

## Step 2: owner-authorized deployment with V2 disabled

Order:
- Step 2a is **before** the app change: snapshot and media check.
- Step 3 migrates.
- Step 2b deploys.

This order follows ROLLBACK.md §3.

**2a. [OWNER-AUTH] Pre-change protection:**
- Encrypted DB snapshot: `systemctl start teka-db-snapshot.service`. Record the object key and the
  `TEKA_SNAPSHOT_OK … key=…` line. Never between 01:45 and 02:15 UTC (`deploy/ovh/backup/RECOVERY_RUNBOOK.md:514-515`).
- Validate the backup receipt with `teka_backup_receipt.py validate` and expect `RECEIPT VALID` (`deploy/ovh/RUNBOOK.md:213-215`).
- The media byte check (MEDIA-BACKUP.md §5) does not apply before the first V2 media exist. Record "no V2 media yet".

**2b. [OWNER-AUTH] Deploy the candidate web image with V2 off. This runs after step 3.**
1. `sudo /srv/tootiye/production/kit-teka/teka-release.sh --root /srv/tootiye/production load /home/ubuntu/teka-incoming/<sha> <sha> --approval-record-sha256=<…> [--dry-run]`
2. `… deploy <web image id> <sha> --confirm=<first 12 hex> [--dry-run]` (`deploy/ovh/RUNBOOK.md:192-193, 229-244`).

The environment must **not** carry `TEKA_V2_RELEASE` and `TEKA_V2_RELEASE_CONFIRM` yet. `canUseV2Release` is then
false (`src/server/v2/feature.ts`).

**Abort if:** deploy exits 1 (refused), 3 (restored) or 4 (ROLLBACK FAILED; act manually with `status`).

## Step 3: separately authorized migrations, then package publication

**3a. [OWNER-AUTH] Read-only migrator verify:**
`sudo /srv/tootiye/production/kit-teka/teka-dbops.sh --root /srv/tootiye/production migrator <release sha> --confirm=db-<12 hex> -- verify`
(`deploy/ovh/RUNBOOK.md:202-203`). Expect head `0023_production_purpose`. Any other head stops the plan.

**3b. [OWNER-AUTH] Migrate (separate authorization):**
- Command: `… migrator <sha> --confirm=db-<12 hex> -- migrate --backup-sha256=<ciphertext sha of 2a> --expect-final-tag 0031_v2_not_assessed`.
- Expect **8 applied (0024–0031)**.
- Then `verify` again. The 0030 and 0031 facts must be strict: `teka_superadmin` is present, and
  `attempt_not_assessed` is present together with the reviewed 0031 journal hash.
- Everything stays closed after migrating: switches false, no household invited (0026 header).

**3c. [OWNER-AUTH] Deploy the app**, which is step 2b.

**3d. [OWNER-AUTH, one signed envelope per action] Calendar, then publication.** These run through the v2-operator
entry (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md:115-120`):
```
sudo "$D" --root "$ROOT" v2-operator "$SHA" "<name>" --confirm="op-${MIGRATOR_IMAGE_ID:7:12}" -- calendar --operator "<name>" --database teka_production [--execute --approval /v2in/approval.json …]
… -- publish --operator "<name>" --database teka_production --media-store <abs store> [--execute --approval …]
```
- Preconditions:
  - R54: the calendar is re-checked against EDU-NC amendments, with reviewer and digest recorded.
  - Every published edition carries an `edition_approval` for exactly its content (0026 `publication_guard`).
  - Only lessons with disposition `include` (owner- and educator-accepted) are packaged.
- After publication: media backup with `--required-digests`, then history-check, then compare
  (`docs/v2-phase07b/ops/MEDIA-BACKUP.md:248-261`, 07-C path `/srv/tootiye/backup/teka-media-backup/teka-v2-media`).
- Abort if: the operator refuses (`calendar_state`, `route_refused`, `manifest_*`), the packages differ from step 1,
  or the backup compare is not exit 0.

## Step 4: read-only production smoke checks

From `deploy/ovh/RUNBOOK.md:246-253` and `docs/v2-phase05c/PRODUCTION-RUNBOOK.md:35,106`:
- `python3 -I deploy/ovh/network/verify_public_edge.py`: liveness 200 with the release; readiness NOT public (403/404);
  HSTS for the exact host.
- Better Stack monitor on `/api/health` is green.
- FootRDC, ActuRDC and SportRDC return 200.
- `teka-release.sh … status` is read-only and prints the v2 state. Expect switches off and 0 households.
- Migrator `verify` (step 3a command) shows the 0031 head.
- `/api/health/ready` cannot see 0024–0031 (R05), so `verify` is the authority.
- A V1 adult account signs in and plays a V1 day. V1 continuity.

## Step 5: activation for at most 5 explicitly invited pilot households

**Preconditions:**
- R57 is signed. It names the households (household UUIDs taken from V1 accounts), grades, start dates (R56), the stop
  lines and the watcher.
- R40 is done, or runs within this pilot under supervision.

**[OWNER-AUTH, signed] actions:**
1. `invite --time-zone Africa/Kinshasa|Africa/Lubumbashi` for each household. Each one is typed at the terminal and
   needs its own envelope. It refuses at 5: trigger `pilot_household_limit`, and `MAX_HOUSEHOLDS = 5`.
2. Set the app environment `TEKA_V2_RELEASE=canonical_pilot` and `TEKA_V2_RELEASE_CONFIRM=invited_households_only`. This
   is a configuration change and needs its own authorization. The overlay command is
   `teka-release.sh --root DIR v2-enable IMAGE_ID RELEASE_SHA --confirm=v2-<first 12 hex of IMAGE_ID> [--dry-run]`
   (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md:33`). It is bound to the running image, and a deploy or rollback closes V2 again.
3. `switches --state read-only`. Observe for 24 h, or for the period the owner sets.
4. `switches --state on`. The operator refuses off→on and ambiguous states. It also refuses unless 1–5 households, a
   published calendar, and approved canonical editions with matching manifests are all present
   (`scripts/v2/release-lib.ts:631-688`).

**Verification:**
- Each invited household sees « Qui joue aujourd'hui ? ».
- An uninvited test account sees V1 only.

**Abort:** use the rollback criteria below.

## Step 6: monitoring

No Grafana or Better Stack change. Phase 08 forbids it; the owner can authorize read-only use.

| Signal | Source | Threshold (stop line) |
|---|---|---|
| App health | Better Stack `/api/health`; `teka-release.sh status` | Any sustained non-200 |
| Teka latency and errors | Grafana (existing), read-only | p95 > 1,000 ms sustained; any 5xx on V2 routes (`CAPACITY-DECISION.md:218-226`) |
| Audio delivery | `/api/v2/pilot/media/*` and `library-media` status codes; family reports | Any 4xx/5xx on approved media; a reported silent clip |
| DB | Grafana MariaDB/PG panels; DB snapshot heartbeats every 15 min | Missed heartbeat; snapshot failure |
| Progress recording | Read-only counts of `lesson_attempt` and `attempt_not_assessed` against expected sessions | Writes refused; replay or 409 anomalies |
| Shared host | Teka cgroup peak; oom_kill (Teka, FootRDC, SportRDC) | Teka > 435 MiB (85 % of 512); **any** oom_kill; FootRDC degradation of any kind |
| Media backup | Daily backup heartbeat; `--required-digests` | Missing heartbeat |

**G6 (R50) is required before step 5.** It cannot be captured before 2026-12-12T15:40Z, and it is not extrapolated.

**Capacity changes:**
- FootRDC keeps priority and is never a donor.
- SportRDC 1.00→0.85 (CPU only, reversible) only if G6 shows it is necessary and safe, with a separate authorization
  (`docs/v2-phase07d/CAPACITY-NOTE.md:21-25`).

## Step 7: rollback criteria and procedures

**Criteria (any one is enough):**
- cross-household exposure;
- a child-safety or content defect;
- broken launch or playback;
- refused or lost progress writes;
- a stop line from step 6;
- an oom_kill on the shared host;
- a backup failure.

**Procedures, in escalating order:**
1. **Stop V2** (no restart, no envelope):
   `… v2-operator <sha> <name> --confirm=op-… -- switches --state off --operator … --database teka_production --execute`.
   For a single household, use `revoke` (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md:152-154`).
2. **Disable the overlay:** `sudo "$T" --root "$ROOT" v2-disable --confirm=v2-disable` (`docs/v2-phase05c/PRODUCTION-RUNBOOK.md:109`).
3. **Roll the application back** to the exact V1 image:
   `teka-release.sh --root /srv/tootiye/production rollback --confirm=rollback [--dry-run]` (`deploy/ovh/RUNBOOK.md:369-376`).
   - This is application-only. **The database stays forward.** 0024–0031 are additive, and V1 reads no V2 data.
   - DB tooling must keep using the newer migrator, because the V1 migrator refuses the V2 schemas.
   - R10 must be proven before the pilot.
4. **Preflight rule (07-C/0031):** `scripts/v2/rollback-preflight.ts --target 07c` applies **only** if a 07-C
   application is ever a rollback target. Exit codes:
   - 0: safe;
   - 2: refused, roll forward;
   - 3: cannot verify;
   - 4: needs an acknowledgement.

   Production never ran 07-C or 07-D, so the rollback target is V1 and the preflight is not on that path
   (`docs/v2-phase07d1/player/ROLLBACK.md:110-125`). There is no production wrapper (R09).
5. **Down migrations** (`rollback-0031.sql` → 0030 → 0029 → 0028 → 0027) are not part of a normal rollback.
   - They run only on an explicit owner decision, as `teka_migrator`.
   - `rollback-0031.sql` refuses while any not-assessed record exists. That is by design: it never discards a learning
     record.

**Data preservation:**
- No rollback step deletes learner rows. Switches and revocation only close access.
- `attempt_not_assessed` is insert-only. `lesson_attempt` rows are only advanced through the guarded compare-and-set and are never deleted by any rollback step. Both stay under household RLS.
- Edition history and approvals are immutable (0026 triggers).
- The pre-change snapshot (2a) is restored only into a NEW database (`deploy/ovh/RUNBOOK.md:380-386`). There is never an
  automatic restore.

## Step 8: owner review before wider activation

After the pilot window, the owner reviews these together:
- monitoring data (step 6);
- the supervised child observations (R40);
- the family feedback;
- progress integrity counts;
- incidents.

**Wider activation is not possible with this release:** the 5-household cap is in the 0026 trigger. Going beyond five
households needs:
- a new reviewed migration;
- the closure of the then-open human gates (rights G4, educator G5a, listening G5b);
- a new owner authorization.
