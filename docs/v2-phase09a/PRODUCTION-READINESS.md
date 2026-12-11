# Phase 09-A: production readiness (OPS stream, 2026-12-10/11)

Branch `claude/v2-p09a-ops` (from `5956c47`, tag `v2-phase08.3-candidate`). Everything below is **local**:
- nothing was pushed, deployed, migrated, published or activated in production;
- no SSH to any OVH host, no production read (not even read-only), no signing-key use, no monitoring, DNS or backup
  configuration change; FootRDC and SportRDC were not touched;
- every key used was a throw-away TEST key generated on this machine and deleted with its lab.

Every result here is a **self-check by the author**, not an independent review (see §4 for the fresh-context review).

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/ops/` (written `EV` below).

Status legend:
- **VERIFIED-LOCALLY**: executed here, on local Docker or local `teka_test_*` databases, with fictional data;
- **PREPARED-NOT-EXECUTED**: commands and tools ready, not run anywhere real;
- **NEEDS-OWNER-AUTHORIZATION**: the next step is a production action or a production read;
- **BLOCKED**: cannot progress until another gate closes.

## 1. Status table

| # | Item | Status | What was verified (measured) | Evidence |
|---|---|---|---|---|
| 1 | R45 signed, upgradeable release (`subsequent-ovh-production`) | VERIFIED-LOCALLY; install and use NEEDS-OWNER-AUTHORIZATION | End-to-end rehearsal with the real `teka-release.sh`, real verifier and real `ssh-keygen` on a TEST ed25519 key (fake Docker, fake read-only GitHub): **38 PASS / 0 FAIL**: first release, subsequent signed upgrade, stale / re-scoped-unsigned (tampered) / expired / replayed / first-scope-after-release records refused, rollback one level. Unsigned (missing or duplicated `.sig`) and downgrade (lineage `behind`, `diverged`, `identical`) refusals are in the Python suites. Shell scenarios **937 passed / 0 failed**. Python: `test_offline_approval` 37, `test_teka_release` 70 (92 via `__main__`), `test_offline_qa` 22, `test_workflows` 19, `test_v2_tooling` 40: all OK | `EV/chain/r45/receipts.txt`, `summary.json`; `EV/chain/sh-scenarios.log`; `EV/suites/web-*.log` |
| 2 | Deployment and rollback plan, local deploy → rollback rehearsal | VERIFIED-LOCALLY (rig); production steps NEEDS-OWNER-AUTHORIZATION | Upgrade rig (`scripts/v2/phase05c-rehearsal/upgrade.sh`) on this tree with the **exact V1 image** `sha256:f3000c6b…` (EXACT_VERIFIED) and the candidate images built at `909d586` (`git diff 909d586 HEAD -- src` is empty on this branch): 0023 DB sealed; candidate web on 0023 **not ready** then V1 back and ready; 4 refusals that change nothing; `migrate` 0024–0031 applied 8, replay 0; V1 keeps serving on 0031; fictional V2 learner rows; **V1 restarted on the upgraded DB with V2 rows (application rollback, DB forward)**: ready, pages and revisit OK, no public row lost, V2 rows untouched; candidate ready on 0031 with no V2 setting. **80/80 steps PASS**, 114.8 s. Docker state before/after identical | `EV/chain/upgrade/evidence/summary.json`, `EV/chain/upgrade.driver.log`, `EV/chain/progress`; procedure: `docs/v2-phase09a/FIRST-RELEASE-PROCEDURE.md` |
| 3 | V2 DB migration preflight | VERIFIED-LOCALLY (rehearsal with the prepared role and simulated V1 traffic); production role creation and runs NEEDS-OWNER-AUTHORIZATION (AUTH-ROLE, AUTH-RO-1, AUTH-RO-2) | `deploy/ovh/db/teka_v2_migration_preflight.py` (read-only, generic journal; every pending file pinned by `--expect-tree-digest`). After review #10: **hard stop line = the V1 schema/security fingerprint** (1,438 catalog items incl. trigger enabled state, rules, schema ACLs, default privileges, Teka role attributes/memberships, event triggers, database ACL; per-function digests); **data check meaningful under traffic** per table class (30 reference: no write, same content; 21 retained: no delete, count not lower; 8 volatile: no truncate), from `pg_stat_all_tables` counters (not RLS-filtered) + storage identity, refused if the server restarted or stats were reset. Runs as the prepared `teka_preflight` role (NOBYPASSRLS, `pg_read_all_stats`, reference tables only): the 29 RLS-forced/ungranted tables are listed as not visible, never compared empty-to-empty; without `pg_read_all_stats` → blocker. Rehearsal `EV/preflight-r3/run.txt`: role SQL applied; R1 no-stats blocker; R2 GO + tree pinned, wrong digest refused; real migrate 0024–0031 between two traffic bursts; compare as the role and as superuser → `v1Unchanged: true` (only the reviewed 0029 privilege change; **no catalog change**); N1 trigger disabled, N2 rule, N3 `GRANT CREATE ON SCHEMA public`, N4 default privileges, N5 retained-row delete, N6 reference update, N7 truncate: each refused. Static scan now flags rules, schema/database grants, default privileges, role grants and DO-block bodies. Unit tests 11 OK | `EV/preflight-r3/`; earlier `EV/preflight/`, `EV/preflight-r2/` (superseded); `deploy/ovh/db/provision-teka-preflight-role.sql`; `deploy/ovh/db/tests/test_migration_preflight.py` |
| 4 | V2 DB + media backup coverage | VERIFIED-LOCALLY; production listing NEEDS-OWNER-AUTHORIZATION | `teka_v2_backup_coverage.py` now also checks a **live database** (`--db`: 33 V2 tables exist, all classified) and **media** (`--media-snapshot`: every approved manifest digest of `edition_approval` must be a backed-up, pinned directory). On a disposable clone with 2 fictional approvals: covered; real `pg_dump -Fc` TOC: 33/33 V2 `TABLE DATA` entries; negative (a third approved manifest absent) → gap, exit 1. Media backup of 2 real manifest directories (2,492 files, 394.6 MB) encrypted to a TEST age key with the DB dump attached and `--required-digests`; `verify --deep` OK | `EV/media/run.txt`, `EV/media/toc.txt`, `EV/media/snapshot.json`; tests `deploy/ovh/backup/tests/test_v2_backup_coverage.py` |
| 5 | OVH off-site backup procedure | VERIFIED-LOCALLY against local stand-ins; real bucket NEEDS-OWNER-AUTHORIZATION | Media: `teka_media_offsite.py push` to a local directory and to the S3 stand-in (`fake_aws.py`: versioned bucket, COMPLIANCE object lock 35 d): 7 files, `check --full --expect-object-lock` OK, second push uploads nothing (1 listing call), 52 stand-in calls in all. DB: the 15-minute `teka-db-snapshot-job.sh` runs inside the LOST-SOURCE lab against a local bucket stand-in (see §2 for the run on this HEAD). No OVH endpoint was called | `EV/media/run.txt` §6; `EV/chain/lost-source-lab.log` |
| 6 | Isolated restore drill (real backup) + V2 disabled after restore | Real drill NEEDS-OWNER-AUTHORIZATION (fetch the real backup); local rehearsal VERIFIED-LOCALLY | **Change:** `teka_restore_rehearsal.py` now runs the broker's fixed V2 switches-off SQL + invariant (byte-identical copies, asserted) on the disposable restored copy and FAILS unless zero V2 switch is on and the canonical gate is closed. Recovery lab on this tree (sealed source built by the real migrator, fictional V2 learner rows, **every family switch ON**, real age + zstd): **169/169 checks**, including the new one: the drill copy was restored with **6 switches on**, then **0** after (0.06 s), 3 switch rows, 2 admitted households kept, `canonical_db() = false` (the copy reads `closed`). Media owner-side restore: pull from the S3 stand-in into a new dir (snapshot pinned), restore, byte compare with the snapshot and with the source: 2,492/2,492 files; restored DB dump identical | `EV/chain/recovery-lab.log` (line « restore drill (HOLD lane) »); `EV/media/run.txt` §7; unit tests `deploy/ovh/backup/tests/test_restore_unit.py` (17) |
| 7 | Emergency stop and V2 deactivation | VERIFIED-LOCALLY; production use is an owner action | On a local `canonical_rehearsal` DB with 5 fictional admitted households and every switch ON, the real operator CLI through a pty: **`revoke` one household 0.63 s** (admitted 5 → 4, `household_admitted = false`); **`switches --state off` 0.47 s** (release + foundation switches false); a second `off` is a no-op; `on` without an envelope is refused. SQL only: 0.056 s. `v2-disable` overlay close: shell scenarios (fake Docker) incl. stale-lock recovery, dbops-lock bypass, wrong-project refusal: part of the 937 passed. Times are local; they exclude SSH, sudo and human typing | `EV/stop/run.txt`; `EV/chain/sh-scenarios.log` |
| 8 | Monitoring query validation (TD-60) + R50 capture | SQL VERIFIED-LOCALLY; PromQL names checked against recorded names; LogQL / latency and the export NEEDS-OWNER-AUTHORIZATION; R50 capture BLOCKED until 2026-12-12T15:40:00Z | `deploy/ovh/monitoring/teka_r50_capture.py`: 6 read-only SQL queries pass on the real schema. **Finding:** two 08.3 PromQL texts used cAdvisor names; replaced (Q1–Q6 use only the recorded `ovh_container_*` names, Teka = `tootiye-prod-web`). LogQL and the p95 histogram unverified. After review #10: the window is **[export END − 14 d, END]** with END recorded from the owner's `query_range` export (`--export-end`), not the capture clock; step **300 s** (4,033 points per series, under Prometheus' default 11,000; a 60 s step would need 20,161 and is refused); a gap = a missing range point (spacing > 1.5 × step inside, > 0.5 × step at an edge); outages shorter than ≈ 10 min can be invisible at this step, so the optional instant `Q1-count` (raw samples vs 20,160 expected) is recorded for the owner. Guards: capture refused before 2026-12-12T15:40:00Z on the real clock (exit 3, nothing written), and an export ending before the guard or after the capture time is refused; malformed times are refusals. **Stated limit:** `testMode` is a label, not a protection — a test record with the flag flipped verifies like a real capture of the same inputs; a JSON record cannot prove its provenance (the owner's own export and review are the protection). Unit tests 11 OK | `EV/monitoring/validation.txt`, `EV/monitoring/query-catalog.json`; `deploy/ovh/monitoring/tests/test_r50_capture.py` |
| 9 | Pilot access control and 5-household limit | VERIFIED-LOCALLY (integration, chain 3 at `63821dd`): 81 passed / 21 skipped / 0 failed; `v2-release` 11/11 incl. « admits exactly five of eight concurrent invitations; revoking frees one place »; `v2-pilot-family` 33/33 (default-off gates); `migrations` 33/33; `health-v2-objects` 4/4. `production-purpose` 21 SKIPPED (needs the dedicated disposable lab cluster; not run here) | `tests/integration/v2-release.test.ts` (0026 guard, 8 concurrent invitations → exactly 5, revocation, activation order) + migrations, health, production purpose, pilot family | `EV/chain/integration/` |
| 10 | Protection of V1, FootRDC, SportRDC | VERIFIED-LOCALLY (static, files only); live hosts NEEDS-OWNER-AUTHORIZATION (read-only) | New static tests (7 OK): web capped `mem_limit 512m` = swap, `cpus 0.75`, `pids_limit 256`, read-only, `cap_drop ALL`; migrators 384m / 0.5 CPU; no named volume; only `edge` + `teka-prod-db-egress` external networks; the V2 overlay is one read-only bind with `create_host_path: false` and empty opt-ins by default; release / dbops / snapshot tools never name a neighbour nor a destructive Docker/DB/systemd verb; DB provisioning creates only `teka_*` roles (no superuser, createdb, createrole, replication, bypassrls) and `teka_production` with `CONNECTION LIMIT 16`; HBA lines only for `teka_production`. The upgrade rig and both labs left the Docker state identical | `deploy/ovh/tests/test_protection_static.py`; `EV/chain/progress` (`docker-state-identical=yes`) |
| 11 | Documents | written | this file, `FIRST-RELEASE-PROCEDURE.md`, `STAGED-ROLLOUT.md`, `deploy/ovh/V2-RELEASE-GATES-PREPARED.md` §6 | |

## 2. Test runs on this branch (exact commands, counts, exit codes)

| Command (from the worktree root unless stated) | Result | Log |
|---|---|---|
| `cd deploy/ovh/web/tests && python3 -m unittest test_offline_approval` / `test_teka_release` / `test_offline_qa` / `test_workflows` / `test_v2_tooling` | 37 / 70 / 22 / 19 / 40 OK, exit 0 each | `EV/suites/web-*.log` |
| `cd deploy/ovh/web/tests && python3 test_teka_release.py` | 92 OK, exit 0 | `EV/suites/web-test_teka_release-main.log` |
| `cd deploy/ovh/backup/tests && python3 run_all.py --with-network-suites` | 162 OK, exit 0 |
| `cd scripts/v2/media-backup/tests && python3 -m unittest discover -s . -p 'test_*.py'` | 122 OK, exit 0 | `EV/suites/` |
| `python3 -I deploy/ovh/backup/tests/test_db_recovery_unit.py` | 64 OK, exit 0 | `EV/suites/recovery_unit.log` |
| `python3 -I deploy/ovh/db/tests/test_migration_preflight.py`; `python3 -I deploy/ovh/monitoring/tests/test_r50_capture.py`; `python3 -I deploy/ovh/tests/test_protection_static.py` | 7 / 8 / 7 OK at `f6fe69a`; after the first review fixes 8 / 8 / 7; **after review #10 + the 0032 adaptations: 11 / 11 / 9 OK, restore unit 17, coverage 9, recovery unit 64, backup run_all 163, web suites unchanged (37/70/22/19/40, 92)** | `EV/suites/final.txt`; `EV/suites/r10-summary.txt` |
| `docker run --rm --network none --hostname vps-test -v "$W:/src:ro" --entrypoint bash postgres:17.11-bookworm /src/deploy/ovh/web/tests/test-teka-release.sh` | 937 passed, 0 failed, exit 0 | `EV/chain/sh-scenarios.log` |
| `docker run … teka-p082-r45-rehearsal:local /src/deploy/ovh/web/tests/rehearse-r45/run.sh` | 38 PASS / 0 FAIL, exit 0 | `EV/chain/r45/` |
| `python3 -I deploy/ovh/backup/tests/integration_recovery_docker.py --work … --node-modules … --node-image teka-p06c-rh-tools:e044179d6007` | 169/169, exit 0, 136.4 s (log `total_seconds`) | `EV/chain/recovery-lab.log` |
| `bash scripts/v2/phase05c-rehearsal/upgrade.sh run --v1-image sha256:f3000c6b… … --tools-image teka-p06c-rh-tools:e044179d6007` | verdict PASS, 80 steps, exit 0 | `EV/chain/upgrade/` |
| `bash docs/v2-phase07b1/qa/tools/run-integration.sh EV/chain/integration tests/integration/{v2-release,migrations,health-v2-objects,production-purpose,v2-pilot-family}.test.ts` | 4 files passed, 1 skipped; 81 passed / 21 skipped (production-purpose); exit 0, 40.6 s | `EV/chain/integration/` |
| `python3 -I deploy/ovh/backup/tests/integration_lost_source_docker.py …` | 52/52, exit 0, 43.9 s (log; 45.5 s wall clock) (chain 3, includes the 15-min snapshot job against a local bucket stand-in) |
| recovery lab rerun after the review fixes (chain 3, `63821dd`) | 169/169, exit 0, 134.3 s (log `total_seconds`; 134.6 s wall clock in `progress3`); Docker state before/after identical | `EV/chain/recovery-lab-r2.log` |
| chain r10 after review #10 + 0032 adaptations (`c75c8f0`, tree at 0031) | R45 38 PASS / 0 FAIL (4.6 s); upgrade rig PASS, 75 steps, 114.4 s; recovery lab **168/170, 2 FAIL** (134.3 s): the seed wrote learning progress on `current_date` (container UTC); the run started 23:53Z, when UTC is the day before Kinshasa, so the 0012 window guard refused it (the enrollment opened « today » in Kinshasa) and the RLS progress check saw 0 rows. Pre-existing time-of-day flaw in `tests/recovery/recovery_source_seed.ts`, not in the review fixes; Docker state identical | `EV/chain/progress-r10`, `EV/chain/recovery-lab-r10.log` |
| recovery lab rerun after the seed clock fix (`ee7828b`: the seed uses `public.teka_learning_today()`, the guard's own clock) | **170/170, exit 0**, 134.5 s; includes the new HOLD-lane check (family gates closed). Ran at 00:01Z, i.e. outside the 23:00–24:00 UTC window, so the fix is shown not to break the lab but the failing window itself was not re-exercised; Docker state identical | `EV/chain/progress-r10b`, `EV/chain/recovery-lab-r10b.log` |

Kept as evidence: the first integration attempt exited 127 because this worktree had no `tools/test-runner/node_modules`
(`EV/chain/integration-FAILED-no-test-runner-modules/`). A symlink to the integration worktree's copy was added (untracked,
not committed) and the subset was rerun in chain 2.

**Caveat (substitute image):** both Docker labs used `teka-p06c-rh-tools:e044179d6007` (node v24.22.3), not the pinned
`sha256:0e2646ab…`, which is absent locally (same caveat as 08.3).

## 3. What only an owner-authorized session can verify

1. The live state: `releases/current`, free space, V1 image digest, the installed tool versions (RUNBOOK §10).
2. The preflight on `teka_production` as the prepared `teka_preflight` role (created only after AUTH-ROLE): head 0023, locks, sizes, the V1 fingerprint right before and after the migration.
3. `pg_restore -l` of a real nightly archive that includes Teka → `teka_v2_backup_coverage.py --toc`.
4. The Grafana labels and series start (R50), whether Loki or an HTTP histogram exists for `tootiye-prod-web` (LogQL L1–L3,
   P1), and the Better Stack export.
5. The real restore drill (fetching the real encrypted backup to the owner's Mac).
6. The shared-host facts behind item 10: actual cgroup limits, networks, volumes, the DB VPS roles and HBA as installed.

## 4. Review

A fresh-context reviewer session (a separate Claude agent given the diff `5956c47..1b9debd^` and the acceptance
criteria, not the author's conclusions; **not a human review**) found no BLOCKER, 2 MAJOR, 6 MINOR. Fixed in `1b9debd`:

| Finding | Fix |
|---|---|
| M1 `verify-record` trusted the record's own fields (an edited verdict or a flipped test record could pass) | the record must equal `capture` recomputed from the same inputs at the recorded instant; every required query input must be present; a capture instant in the future is refused; input file names must be plain names. **Remaining limit:** a test record whose `testMode` is flipped equals a real capture at that instant; provenance of the inputs is the owner's export session |
| M2 preflight `--compare` checked row counts only | per-table md5 of every row's text form; relation owner/ACL, column ACLs, views, enum values, and function return type / strictness / parallel / language in the digests; before/after must be the same database, in time order |
| m1 empty journal gave GO; malformed journal traceback | `target_has_no_migration_journal` blocker unless `--allow-empty`; empty/malformed journal → exit 2 |
| m3 `--media-snapshot` without a required source; fail-open digest parsing | refused (exit 2); a non-hex digest line or a malformed snapshot is an error |
| m4 a lone `teka_superadmin` schema passed the restore judge | refused as an unreviewed V2 schema set |
| m5 R50 coarse export step could hide gaps | superseded by review #10 M3 (§4b): a 300 s step is used (Prometheus' 11,000-point default makes 60 s impossible over 14 d; the earlier « 60 s step (G6 procedure) » claim was unsupported and is withdrawn); the gap rule follows the step and the raw-sample count is recorded |
| m6 protection test gaps | `network_mode`/`privileged`/host namespaces checked; `rehearse.sh` excluded explicitly (local rig) |

After the fixes: the preflight rehearsal was rerun on a fresh 0023 DB (`EV/preflight-r2/run.txt`: same outcomes; the
row-content digests of every public table are unchanged by 0024–0031) and the recovery lab was rerun in chain 3
(`EV/chain/progress3`: 169/169). The fixes themselves were not re-reviewed by a second fresh session.

### 4b. Second fresh-context review (#10, a Claude agent session run by the coordinator; not a human review)

Findings `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/review-independent-10/FINDINGS.md`: 3 MAJOR,
7 MINOR. Fixed on this branch (commit after `e1f02c5`):

| Finding | Fix | Verified by |
|---|---|---|
| M1 fingerprint missed trigger enabled state, rules, schema ACLs, default privileges, role memberships, event triggers; scan missed rules, schema grants, default privileges, role grants, DO bodies | all added as catalog items (one md5 each, diffs listed by key) and to the static scan | `EV/preflight-r3/run.txt` N1–N4 (the reviewer's 3 changes + default privileges, each refused); unit tests |
| M2 compare unusable on live production | redesigned: schema/security = hard stop line; data per table class from RLS-agnostic counters + storage identity; statistics continuity required; prepared `teka_preflight` role (PREPARED-NOT-EXECUTED); tool reports what the role cannot see, refuses without `pg_read_all_stats`; BEFORE taken right before `migrate` | `EV/preflight-r3/run.txt` R0–R2, E2/E3 under simulated traffic, N5–N7 |
| M3 R50 window from the capture clock; 60 s step impossible | window from the recorded export END; 300 s step (4,033 points); gap rule tied to the step; « 60 s » claim withdrawn | unit tests (16:04 / 16:10 / days later all COMPLETE on the same export; one missing point = 600 s gap) |
| m1 test-mode limit overstated | stated as a limit in the tool docstring, row 8 and the gates file §6.4 | — |
| m2 snapshot service installed after step 6 | new step 5b before step 6 | procedure |
| m3 reused read-only authorization | AUTH-RO-1 … AUTH-RO-5, each named | procedure |
| m4 pending files not pinned | `treeDigest` + `--expect-tree-digest`; each pending tag listed with its sha256 | unit test; R2b |
| m5 wrong evidence pointer / time | `recovery-lab-r2.log`, log times 136.4 s / 134.3 s / 43.9 s | §2 |
| m6 static test gaps | per-service settings, overlay keys, `docker stop/kill/rm/restart/update`, `compose stop/kill`, GRANT targets and memberships, neighbour names only inside `FORBIDDEN_*` constants | `deploy/ovh/tests/test_protection_static.py` 9 OK |
| m7 constraint name | `pilot_household_limit` (operator code `household_limit`) | STAGED-ROLLOUT |

These fixes were not re-reviewed by a third session.

### 4b-bis. Final chain on the merged head 1c99e63 (before the review #14 fixes)

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/final/chain/` (`progress.tsv`, `progress2.tsv`,
`COMMANDS.txt`, `SHA256SUMS`). tsc / eslint (incl. rig tools) exit 0; vitest unit 1,859/1,859; builder 78/78; integration
984 passed / 28 skipped; R45 38/0; recovery lab 172/172 (a restored `pilot_programme` row, both family gates closed);
operator rig (`candidate.sh` 1c99e63, down chain from rollback-0032): run 171 PASS / 0 FAIL, operator 138 PASS / 0 FAIL,
verdict PASS_WITH_BLOCKERS (the two long-standing NOT_EXECUTED exact-V1 items); upgrade rig PASS 75 (applied 9, 33
recorded, readiness objects 9 of 9); preflight r3: 9 pending, all expectations met; audio-qa 114, audio-prep 208
(15 skipped), release-candidate 24, site checks Chromium + WebKit 63/63; Next build and the pilot browser spec on the
canonical rig: Chromium, WebKit, Firefox 1/1 each. One real defect: `test_v2_backup_coverage` 34 ≠ 33 (review #14 N6,
fixed in 1a058cc). Harness-only failures were rerun in `chain2.sh`, cause stated in that file.

### 4c. Third fresh-context review (#14, of the merged head 1c99e63; a Claude agent session; not a human review)

Findings: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/review-independent-14/FINDINGS.md`. OPS fixes
on `claude/v2-p09a-ops` after merging `claude/v2-phase09a` (fast-forward to 1c99e63):

| Finding | Fix | Verified (self-checked, this session) |
|---|---|---|
| N1 MAJOR: the pilot programme row is a production write no step covers | FIRST-RELEASE-PROCEDURE 13b [AUTH-PROGRAMME] (after publication, before stage 1) with exact SQL, verification and effect; STAGED-ROLLOUT entry criterion + [AUTH-PROGRAMME-REMOVE] (after switches off) + rollback row; wrapper `deploy/ovh/db/teka_pilot_programme.py`: dry run by default (prints SQL, connects to nothing), validates values (window fixed 2026-09-01…11, `starts_on` after it, text limits), `--confirm` runs one transaction as `teka_migrator` only, on `teka_production` / `teka_test_*` only, refuses with any V2 switch on, never writes a switch, psql variables, verification output; unsigned (no signing-key work) | unit 5 OK; live on a migrated `teka_test_*` DB (`EV/preflight-r4/run.txt` P0–P8): dry run writes nothing, refusals (window, switch on for record and remove, non-migrator role), record and re-record (every column), remove, V1 compare around record `v1Unchanged: true` |
| N2: settings and overloads missed | fingerprint adds `pg_db_role_setting` (database and `teka_*` role settings incl. `search_path`); a new public function sharing a V1 function name is `v1_function_overload_added` (accept: `--accept-change 'overload NAME'`) | unit 12 OK; preflight r4 N8 (ALTER DATABASE … SET search_path), N9 (ALTER ROLE teka_app IN DATABASE … SET), N10 (`teka_ctx_user(text)` beside `teka_ctx_user()`): each rc 1 |
| N3: retained-table INSERT/UPDATE invisible; scan gaps | stated limit in the tool docstring, V2-RELEASE-GATES-PREPARED §6 and here; scan adds MERGE, data-modifying WITH, COPY, DROP/REASSIGN OWNED, CREATE TABLE/INDEX in public, and « call: » warnings for public/unqualified function calls at migration time (string literals ignored) | unit test with 11 hits / 7 non-hits; preflight r4 L1 (UPDATE of a retained table: rc 0, the stated limit, observed); S 14 hits. On the merged tree the scan adds one warning: 0027's migration-time checks call `public.teka_jsonb_sha256` (a read-only digest) |
| N4: write steps inside read-only authorizations | 9a [AUTH-GRANT] (exact column grant + verification) split from AUTH-RO-3; 11b [AUTH-SMOKE] (V1 sign-in and a V1 day write rows) split from AUTH-RO-4; preamble rule | docs |
| N6: stale counts after the merge | `test_v2_backup_coverage` derives the table count from the broker classification and the journal (34 with 0032); procedure counts derived from the journal (9 pending, 33 recorded, 34 V2 tables) | coverage 9 OK on the merged tree (it failed 34 ≠ 33 in the final chain on 1c99e63, before the fix) |
| NOTE: 1 s capture resolution | `capturedAt` has microseconds | preflight r4 Q: two captures 0.24 s apart compare rc 0 |
| N5 (playback.py) | AUDIO stream, not changed here | — |

### 4d. Fourth fresh-context review (#15; a Claude agent session; not a human review)

Findings: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/review-independent-15/FINDINGS.md`. Fixes in
`4301ee6` (after merging `claude/v2-phase09a` @ 6b173b0):

| Finding | Fix | Verified (self-checked) |
|---|---|---|
| MAJOR-1 the programme step could not run as written (DB socket vs `pg_hba`, password only in the WEB secret) | production path = `teka-dbops.sh migrator <sha> --confirm=db-<12 hex> -- pilot-programme record\|remove\|verify` on W (`scripts/db/production/programme-lib.ts` in the release's production-migrator image; WEB secret file + Teka CA, verify-full, target identity); dry run default, `--execute`; one transaction; `current_user` and `session_user` = teka_migrator; switch rows `FOR SHARE`; parameters; read-back. Procedure 13b, rollback row, STAGED-ROLLOUT remove, PILOT-ACCESS. The Python wrapper is now a local rehearsal tool (session_user, `FOR SHARE`, refuses a password in `--dbname`) | unit 3 (`tests/unit/production-programme.test.ts`), integration 1 (`tests/integration/production-programme.test.ts`: dry run, record, re-record, verify, refused with a switch on / as teka_app / as superuser SET ROLE, remove); operator rig on 4301ee6 (`EV/r15/candidate/`): `b2_programme_via_production_migrator` PASS (dry run, record, verify, remove through the candidate production-migrator image, verify-full TLS); run 171 PASS / 0 FAIL, operator 139 PASS / 0 FAIL, PASS_WITH_BLOCKERS (the long-standing exact-V1 items). The real `teka-dbops.sh` call on W: PREPARED-NOT-EXECUTED |
| MINOR-2 pending formula | `treeCount - 24` | doc |
| MINOR-3 stage-1 verify | 13c [AUTH-RO-6]: read-only SQL as `teka_preflight` (9a grants SELECT on the programme and the three toggle tables) | doc |
| Suites at 4301ee6 | OPS suites all OK (`EV/suites/r15-summary.txt`: preflight 13, pilot programme 5, coverage 9, backup 163, recovery 64, web 37/70/22/19/40/92, R50 11, protection 9, restore 17, media-backup 122); vitest unit 1,862/1,862 with a root node_modules symlink (`EV/suites/r15-vitest-unit-rootnm.log`; without it 7 tests that read files under node_modules/ fail: environment); tsc, eslint 0 | — |
| N3 rest | scan: CALL, public-qualified calls inside V2 writes (« call: »), CREATE VIEW/SEQUENCE/FUNCTION/PROCEDURE in public (« create: »; 0029's four reviewed definers now listed) | preflight unit 13 |
| NOTE-4 | session_user checked (both paths) | unit + integration |

## 5. Migration 0032 (APP stream) — readiness on this branch, before the merge

`0032_v2_pilot_programme` (branch `claude/v2-p09a-app`, commit `59bdd19`, sha256 `7bc5d0cc…1c23`, journal `when`
1797600000000) creates the optional singleton `teka_v2_release.pilot_programme`. No APP source is copied here; the OPS
tools reference it by its reviewed identity:

| Where | Change | Verified here (tree at 0031) |
|---|---|---|
| `deploy/ovh/backup/teka_db_recovery.py` | `pilot_programme` in `V2_KEPT_TABLES` (restored exactly; enables nothing by itself); `V2_TABLE_SINCE` marks it as created by 0032 | unit 64 OK |
| `teka_v2_backup_coverage.py` | a table classified ahead of its migration is expected only where the tree has it (static/TOC) or the DB journal records it (`--db` reads the journal hashes) | unit 9 OK, incl. a merged-tree copy built from the APP commit's Git objects: covered; a 0032 TOC without its table data → gap |
| `tests/test_db_recovery_unit.py` frozen digests | two reviewed tree states only: the 0031 state, or exactly + `0032_v2_pilot_programme.sql`, `meta/0032_snapshot.json` and the 0032 journal (`7435ff27…25f7`) | merged copy accepted; an altered 0032 file or a missing 0032 snapshot refused |
| `teka_restore_rehearsal.py` | the drill also reads `family_open(false/true)` and the restored `pilot_programme` row count, and FAILS unless both family gates read false | unit 17 OK; recovery lab seeds a programme row when the tree has 0032 and asserts the gates closed (chain r10b on 0031: 170/170; the 0032 part is inert) |
| `scripts/v2/phase05c-rehearsal/upgrade.sh` | final tag, pending count/list, totals and readiness objects derived from the journal (0032 adds `teka_v2_release.pilot_programme`) | chain r10 on 0031: PASS, 75 steps |
| `operator.sh` / `run.sh` | 0032 pinned-row message and « 0032 without 0031 » issue (mirroring APP `production-db.ts`), `table0032` in the down-chain catalog check, `DOWN_DROPS` 0032 | `bash -n`; full run needs the merged tree |
| `rehearse-r45/helper.py` | signed `expected_final_tag` = the mounted tree's last tag | chain r10: 38 PASS / 0 FAIL |
| preflight | generic already; the static scan of the APP 0032 finds no V1 touch | checked against the file from `59bdd19` |

The release tools (`teka_release.py`, `test-teka-release.sh`, `test_offline_approval.py`) treat the tag as signed data
(format-checked; `teka-dbops.sh migrate` refuses any mismatch with the migrator image's own journal): their `0031` literals
are fixture data, not tree pins.

**To re-run after the merge (APP then OPS)**, on the merged head: the unit suites above; the recovery lab (now with a
programme row); the upgrade rig with `TEKA_RB_EXPECT_FINAL_TAG=0032_v2_pilot_programme` and candidate images built from
the merged head (the 909d586 images predate 0032; expected: applied 9, 33 recorded, 9 readiness objects); the R45
rehearsal; the operator rig with `TEKA_RH_DOWN_CHAIN="docs/v2-phase09a/rollback-0032.sql docs/v2-phase07d1/player/rollback-0031.sql docs/v2-phase07c/superadmin/rollback-0030.sql docs/v2-phase07c/security/rollback-0029.sql docs/v2-phase07b1/enrollment/rollback-0028.sql"`;
the integration subset; the preflight rehearsal (`EV/preflight-r3/run.sh`: expect 9 pending and the 0032 tree digest).

## 6. Phase 09-A.1 amendment: audio gate (2026-12-11, OPS stream `claude/v2-p09a1-ops`)

Documentation only; no tool in §1–§5 changed. **Audio gate (G5b, amended):** every audio file of each lesson in the release is `HUMAN_ACCEPTED` or `AUTO_ACCEPTED` in the frozen acceptance-state file `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/acceptance/acceptance-state.json` (path placeholder until the coordinator freezes it; schema `teka-v2-audio-acceptance/1`), each decision bound to the file's sha256 (changed bytes need a new verification); the critical-only human queue has no open item for the lessons released; a lesson with any `HUMAN_REVIEW_REQUIRED`, `REGENERATION_REQUIRED` or `BLOCKED` file is excluded from the release, not blocking it. The exhaustive listening of ordinary audio no longer applies (owner directive 2026-12-11). `AUTO_ACCEPTED` is publication eligibility only: not educator approval, rights clearance or deployment authorization; unplayed owner accepts are never counted as human-listened.

Where it is applied: `FIRST-RELEASE-PROCEDURE.md` §0 and step 13, `STAGED-ROLLOUT.md` stage-1 entry criteria,
`deploy/ovh/V2-RELEASE-GATES-PREPARED.md` §7, `docs/v2-phase08/readiness/RELEASE-GATES.md` R34 / R35. Not changed: backup
coverage, the isolated real restore drill, migration verification, the signed approval, rights, educator validation,
essential real-device and supervised child tests, privacy and access control, V1 and learner-data preservation,
emergency rollback, FootRDC / SportRDC protection (items 1–10 above stand as written). Enforcement today is documentary:
the gate check on the frozen candidate is the coordinator's acceptance engine (not part of this stream); the v2-operator
publication path does not read the acceptance-state file. Authorizations in order: `docs/v2-phase09a1/AUTHORIZATIONS.md`;
R51: `docs/v2-phase09a1/R51-CAPACITY-ASSESSMENT.md`; milestones: `docs/v2-phase09a1/RELEASE-TIMELINE.md`.
