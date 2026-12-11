# V2 operational release gates: prepared procedures (Phase 08.3, release stream, task 7; Phase 09-A additions in §6)

**PREPARED, NOT AUTHORIZED.**
- Nothing in this file has been run against the OVH hosts. Every step marked OWNER needs the owner's separate,
  explicit authorization for that specific action (`docs/DEVELOPMENT_WORKFLOW.md` §0.5).
- V1 stays unchanged and V2 stays disabled.
- No signing key, deployment, migration, monitoring change or capacity change is part of this phase.

This file collects in one place:
- the order of the owner steps;
- the commands that already exist, with their reviewed sources;
- what Phase 08.3 added: the V2 backup coverage check, the lab results and these query texts.

The authoritative texts stay:
- `deploy/ovh/RUNBOOK.md` (release, §6 / §6b, rollback §7);
- `deploy/ovh/backup/README.md` (off-site backup inclusion);
- `deploy/ovh/backup/RECOVERY_RUNBOOK.md` (recovery, §7a V2);
- `docs/v2-phase08/readiness/ROLLOUT-PLAN.md` (pilot steps and stop lines).

## 1. R45: the signed, upgradeable release mode

State: MET locally in Phase 08.2 (`cf5757b`, `34bb448`, `04413e7`, `ae2c785`). It is not installed, and no key has
been used. The OWNER steps, in order; each one is its own authorization:

1. **P1 amendment.** The owner dates and signs the amendment that allows `subsequent-ovh-production`.
2. **Read-only re-check** (`deploy/ovh/RUNBOOK.md` §10) on WEB:
   - `releases/current` (RELEASE, IMAGE, MODE=teka);
   - free space;
   - the exact V1 image digest.
3. **Install the release tooling** at the reviewed commit on WEB:
   - same owner and mode;
   - `teka_release.py` self-test;
   - no deployment yet.
4. **Write the approval record offline** on the owner's machine:
   - `--release-scope subsequent-ovh-production`, with `replaces` = the current {release_sha, web_image_id, ahead_by}
     and the signed `expected_final_tag`;
   - 24 h validity, single use.

   The key never leaves the owner's machine.
5. **`load`, then `deploy`** under `releases/.lock` (RUNBOOK §6/§6b). The `scope_gate` re-checks the record against
   `releases/current` at both steps. `migrate` refuses unless `--expect-final-tag` equals the signed tag.
6. **Verify:**
   - `teka-release.sh status`;
   - private readiness `200 ready <sha>`;
   - Better Stack `/api/health` green (read-only view).

## 2. OVH off-site backup that includes the V2 schemas

The nightly DB-VPS script `ovh-db-backup.sh` (02:00 UTC) takes a **whole-database** `pg_dump -Fc` of `teka_production`
once Teka's single array entry is added. The tool is `deploy/ovh/backup/teka_backup_include.py`: `plan` → `preflight` →
`apply --confirm=include:<sha12>`. All V2 schemas are then in the dump, because nothing is excluded.

**New in 08.3: a coverage check against drift.** `deploy/ovh/backup/teka_v2_backup_coverage.py` is read-only and
reads files only. It runs:

| Check | What it proves | Today |
|---|---|---|
| static | every table created by migrations 0024+ is classified by the recovery broker (`V2_KEPT_TABLES` + `V2_TOGGLE_TABLES`); no classified table is stale; every new schema is in `V2_SCHEMAS` | 33 tables in 0024–0031, all classified by the broker, at `dccc0dd`. This is a static check: a regex over the migration SQL. It is not a database check. `--toc` has never been run on a real archive. That V2 is off after a restore comes from the broker unit tests, not from a lab assertion (review #6 NOTE-3) |
| `--toc <pg_restore -l output>` | every classified V2 table has exactly one `TABLE DATA` entry in the archive; no unclassified V2 table data | to be run on the owner's own listing |

It is wired into `deploy/ovh/backup/tests/run_all.py` (5 tests, `test_v2_backup_coverage.py`).

OWNER use after the first nightly run that includes Teka:
- take a `pg_restore -l` listing of that archive, on the DB VPS or on the restore-drill host, with no data leaving it;
- run `teka_v2_backup_coverage.py --toc <listing>`. Expected result: `covered: true`.

## 3. Restore drill plan (R49, OWNER)

1. Pick the archive of night N from the off-site copy (its receipt and sha256 come from `teka_backup_receipt.py`).
2. On a **disposable** cluster, never `teka_production`:
   `teka_restore_rehearsal.py` → new database `teka_restore_check_<date>`. It is expected to read `closed`, because
   the purpose seal binds the database name and cluster. Do not re-seal.
3. Run the V2 coverage check on the archive listing (§2), then compare row counts between the archive and the source
   at the snapshot point (`teka_db_recovery.py snapshot-identity` digests).
4. Record the timing and the result in a receipt. Drop the disposable cluster.
5. Promotion to production is never part of the drill (`deploy/ovh/PRODUCTION_PURPOSE.md` §4).

Lab evidence on the V2 tree (Phase 08.3, local Docker, fictional data), at
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/release/t6-labs/`:

| Lab | Result |
|---|---|
| LOST-SOURCE | **52/52** (`lost_source.log`) |
| Total loss, run 1 | **109/110**. The one failed check is « docker state identical to the baseline »: something else on this shared machine changed Docker state during the run. Kept as evidence |
| Total loss, run 2 | **110/110** (`total_loss-run2.log`). Docker state before and after was recorded and is identical |
| Backup suites | `run_all.py --with-network-suites` OK |

**Caveat: substitute node image.** Both labs ran with a substitute node image: `--node-image
teka-p06c-rh-tools:e044179d6007` (node v24.22.3). The pinned image `sha256:0e2646ab…` is absent locally and was not
pulled. The labs print `pinned`/`substituted`; the option was added in commit `57d9db2`.

## 4. Rollback, signing, monitoring, emergency stop

- **Emergency stop (V2 only, no restart, no envelope):**
  - all V2: the `v2-operator … switches --state off … --execute` path;
  - one household: `revoke` (ROLLOUT-PLAN step 7.1).
  - The canonical DB order off → read-only → on is enforced and tested (`tests/integration/v2-release.test.ts`,
    « activateProduction »).
- **Overlay off:** `v2-disable --confirm=v2-disable`.
- **Application rollback:** `teka-release.sh … rollback --confirm=rollback [--dry-run]`.
  - Application-only, one level. The database stays forward: 0024–0031 are additive and V1 reads no V2 data (R10 MET locally, with a caveat).
- **Database:** never automatic. A restore goes only into a NEW database (§3).
- **TD-49 is kept as it is:** after any recovery, the broker turns every V2 runtime switch off (plan
  `teka-recovery-reconcile/3`). Re-enabling goes through the signed operator path. This remains a design choice that
  the owner confirms.
- **Signing:** the release approval (§1) and the V2 operator envelopes for `on` use owner-held keys only. No agent
  holds or uses a signing key.

## 5. Monitoring queries (text only)

**« to be validated read-only by owner-authorized session »**

These are query texts, not changes. Label names (`job`, `container`, `service_name`) are assumptions: the Alloy
pipeline configuration was not read in this phase. Adjust them to the existing labels in a read-only Grafana Explore
session. Nothing may be saved as a dashboard or alert without a separate authorization.

LogQL (Loki, if Alloy ships the Teka container logs):

```
# 5xx on V2 routes, per 5 minutes
sum by (route) (count_over_time({container=~"teka.*"} |= "/api/v2/" | json | status >= 500 [5m]))
# media delivery errors (approved media must never 4xx/5xx)
sum (count_over_time({container=~"teka.*"} |~ "/api/v2/pilot/(media|library-media)/" | json | status >= 400 [5m]))
# progress write refusals (409 replay / guard)
sum (count_over_time({container=~"teka.*"} |~ "/api/v2/pilot/.*/(attempt|progress)" | json | status = 409 [15m]))
```

PromQL (cAdvisor/node metrics, if scraped by Alloy). **Superseded in Phase 09-A (§6.4):** the recorded exporter is
`ovh_container_*` with label `name`, and the Teka container is `tootiye-prod-web`; the first two texts below match
neither. Use `deploy/ovh/monitoring/teka_r50_capture.py queries` instead:

```
# Teka cgroup memory against the 435 MiB stop line (85 % of 512 MiB)
max_over_time(container_memory_working_set_bytes{name=~"teka.*"}[5m]) / 1024 / 1024
# oom kills on the shared host (any > 0 is a stop line; FootRDC and SportRDC included)
increase(container_oom_events_total[1h])
# p95 latency, only if an HTTP histogram exists (none is known for Teka; otherwise use Better Stack response times)
histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{job=~"teka.*"}[5m])))
```

Read-only SQL (as a read-only role, against `teka_production`, by the owner):

```sql
select count(*) filter (where finished_at is null) open_runs, count(*) filter (where finished_at is not null) finished,
       max(updated_at) last_write from teka_v2_pilot.lesson_attempt;
select count(*) from teka_v2_pilot.attempt_not_assessed;
select count(*) filter (where revoked_at is null) admitted from teka_v2_release.pilot_household;   -- must be <= 5
```

**Time-bound gate:** the 14-day capture R50 / G6 cannot start before **2026-12-12T15:40Z** and is never extrapolated.

## 6. Phase 09-A additions (OPS stream, local only)

Still **PREPARED, NOT AUTHORIZED** for any real host. Status table with evidence: `docs/v2-phase09a/PRODUCTION-READINESS.md`.
Ordered procedure: `docs/v2-phase09a/FIRST-RELEASE-PROCEDURE.md`; stages 1 → 3 → 5: `docs/v2-phase09a/STAGED-ROLLOUT.md`.
Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/ops/`.

1. **Migration preflight** `deploy/ovh/db/teka_v2_migration_preflight.py` (read-only, one transaction): journal vs the
   release tree (generic: 0032+ need no change; every file pinned by `--expect-tree-digest`), `--expect-applied`,
   `--expect-final-tag`, `--expect-purpose`, locks (needs `pg_read_all_stats`, else a blocker), sizes. `--compare` of a
   BEFORE capture taken right before `migrate` and an AFTER capture: the **hard stop line** is the V1 schema/security
   fingerprint (catalog items incl. trigger enabled state, rules, schema ACLs, default privileges, Teka role attributes
   and memberships, event triggers, database and role settings incl. `search_path`; per-function digests; a new public
   overload beside a V1 function name is a problem); the data part is what is meaningful while V1 serves (reference
   tables unwritten and identical, retained tables without deletes, no truncation), from RLS-agnostic counters, refused
   if the server restarted in between. **Stated limit:** INSERT / UPDATE of retained tables (V1 writes them itself) is
   not detectable under traffic; the static scan (writes/DDL on public, MERGE, data-modifying WITH, COPY, DROP/REASSIGN
   OWNED, new tables/indexes in public, « call: » warnings for public function calls incl. CALL and public calls inside V2 writes, « create: » for new public views / sequences / functions, DO bodies) and the review of each
   pending migration cover it. It runs as the prepared `teka_preflight` role
   (`deploy/ovh/db/provision-teka-preflight-role.sql`, PREPARED-NOT-EXECUTED, NOBYPASSRLS, reads no family data). The one
   reviewed V1 privilege change on the 0024–0032 path is 0029's `GRANT EXECUTE ON FUNCTION public.teka_ctx_user() TO
   teka_migrator` (`--accept-privilege-change 'teka_ctx_user()'`); the rehearsal shows no other V1 catalog change.
2. **Coverage against a live DB and the media** (`teka_v2_backup_coverage.py --db`, `--media-snapshot`,
   `--emit-required-media`): the V2 tables that exist must be classified; every approved media manifest
   (`edition_approval.media_manifest_sha256`) must be a backed-up, pinned directory of the media snapshot.
3. **Restored environments start with V2 disabled.** `teka_restore_rehearsal.py` now applies the broker's fixed V2
   switches-off part + invariant to the disposable restored copy and fails unless zero switch is on and the canonical
   gate is closed. Independently, a restored copy reads purpose `closed`, so `teka_v2_release.canonical_db()` is false and
   `teka_v2_pilot.family_open()` is false whatever the switches say. Recovery lab: 6 switches on as restored → 0.
4. **Monitoring (TD-60):** `deploy/ovh/monitoring/teka_r50_capture.py` holds the catalog: PromQL Q1–Q6 on the recorded
   `ovh_container_*` names (checked against the names recorded in `docs/v2-phase05c/evidence/monitoring-observed.md` and
   `docs/v2-phase05b/ops/monitoring.md`), LogQL L1–L3 and the p95 histogram marked **unverified** (no Loki stream or HTTP
   histogram was ever observed for Teka), read-only SQL S1–S6 validated against the real schema. The **R50 capture**
   records owner-exported Prometheus `query_range` matrices (14 days, **300 s step**: 4,033 points per series, under
   Prometheus' default 11,000), with the window taken from the recorded export END (`--export-end`), never from the
   capture clock. It refuses before **2026-12-12T15:40:00Z**, never fills or scales missing history, and
   `verify-record` refuses early, short, edited or input-changed records and any record flagged `testMode: true`.
   **Limit:** `testMode` is a label, not a protection: a test record with the flag flipped verifies like a real
   capture of the same inputs; a record cannot prove its provenance. Outages shorter than ≈ 10 min can be invisible at
   a 300 s step (the optional raw-sample count `Q1-count` is recorded for the owner).
5. **Static protection tests** `deploy/ovh/tests/test_protection_static.py` (per-service caps and hardening, the V2
   overlay adds only environment + one read-only bind, networks, no shared volume, Teka-only DB roles, grants and HBA, no
   destructive Docker/compose/DB/systemd verb or neighbour name in the release/DB/snapshot tools).

Owner authorizations still needed, in order (details in FIRST-RELEASE-PROCEDURE.md): preflight role creation
(AUTH-ROLE); read-only session AUTH-RO-1 (preflight GO, coverage `--toc`, RUNBOOK §10) and a separate read-only Grafana
session (labels, R50 export); P1 amendment; tooling install on WEB; push + candidate;
offline approval record; snapshot service install (before the pre-change snapshot); pre-change snapshot; load;
AUTH-RO-2 captures around migrate; migrate; AUTH-GRANT (one column grant for coverage); AUTH-RO-3 coverage; deploy;
AUTH-RO-4 read-only smoke; AUTH-SMOKE write smoke (V1 sign-in and a V1 day); remaining backup installations; calendar +
publication; AUTH-PROGRAMME (the pilot programme row through `teka-dbops.sh migrator … -- pilot-programme record --execute`, switches off) and the read-only AUTH-RO-6 check; then each
rollout stage separately; AUTH-PROGRAMME-REMOVE at the end of the pilot. The real restore drill needs the owner to fetch the real encrypted backup.

## 7. Phase 09-A.1 amendment: audio gate (2026-12-11)

Still **PREPARED, NOT AUTHORIZED**; documentation only. **Audio gate (G5b, amended by the owner directive of
2026-12-11):** every audio file of each lesson in the release is `HUMAN_ACCEPTED` or `AUTO_ACCEPTED` in the frozen acceptance-state file `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/acceptance/acceptance-state.json` (path placeholder until the coordinator freezes it; schema `teka-v2-audio-acceptance/1`), each decision bound to the file's sha256 (changed bytes need a new verification); the critical-only human queue has no open item for the lessons released; a lesson with any `HUMAN_REVIEW_REQUIRED`, `REGENERATION_REQUIRED` or `BLOCKED` file is excluded from the release, not blocking it. The exhaustive listening of ordinary audio no longer applies (owner directive 2026-12-11). `AUTO_ACCEPTED` is publication eligibility only: not educator approval, rights clearance or deployment authorization; unplayed owner accepts are never counted as human-listened.

The gate applies at publication (`docs/v2-phase09a/FIRST-RELEASE-PROCEDURE.md` §0 and step 13) and at every rollout stage
(`docs/v2-phase09a/STAGED-ROLLOUT.md`). Every other gate of §1–§6 is unchanged. The ordered list of owner authorizations
(scope, impact, preconditions, verification, rollback, French grant sentence) is now
`docs/v2-phase09a1/AUTHORIZATIONS.md`; the R51 capacity method is `docs/v2-phase09a1/R51-CAPACITY-ASSESSMENT.md`.
