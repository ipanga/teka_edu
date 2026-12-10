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
| 3 | V2 DB migration preflight | VERIFIED-LOCALLY; production run NEEDS-OWNER-AUTHORIZATION (read-only session) | New `deploy/ovh/db/teka_v2_migration_preflight.py` (read-only, generic journal list). On a real 0000–0023 + curriculum DB: 8 pending, GO; wrong expectations refused; real migrator 8 applied (0.51 s); 0 pending after; **before/after compare: V1 tables, constraints, indexes, triggers, policies, RLS and public row counts unchanged; 4 public functions added; one privilege-only change (0029 `GRANT EXECUTE ON teka_ctx_user() TO teka_migrator`) refused until named with `--accept-privilege-change`**; simulated 0032 picked up generically (and its `ALTER TABLE public…` flagged); changed applied file, DB ahead of tree and an idle-in-transaction session are blockers. Unit tests 7 OK | `EV/preflight/run.txt`, `before.json`, `after.json`; after review fixes `EV/preflight-r2/run.txt` (row contents unchanged too); `deploy/ovh/db/tests/test_migration_preflight.py` |
| 4 | V2 DB + media backup coverage | VERIFIED-LOCALLY; production listing NEEDS-OWNER-AUTHORIZATION | `teka_v2_backup_coverage.py` now also checks a **live database** (`--db`: 33 V2 tables exist, all classified) and **media** (`--media-snapshot`: every approved manifest digest of `edition_approval` must be a backed-up, pinned directory). On a disposable clone with 2 fictional approvals: covered; real `pg_dump -Fc` TOC: 33/33 V2 `TABLE DATA` entries; negative (a third approved manifest absent) → gap, exit 1. Media backup of 2 real manifest directories (2,492 files, 394.6 MB) encrypted to a TEST age key with the DB dump attached and `--required-digests`; `verify --deep` OK | `EV/media/run.txt`, `EV/media/toc.txt`, `EV/media/snapshot.json`; tests `deploy/ovh/backup/tests/test_v2_backup_coverage.py` |
| 5 | OVH off-site backup procedure | VERIFIED-LOCALLY against local stand-ins; real bucket NEEDS-OWNER-AUTHORIZATION | Media: `teka_media_offsite.py push` to a local directory and to the S3 stand-in (`fake_aws.py`: versioned bucket, COMPLIANCE object lock 35 d): 7 files, `check --full --expect-object-lock` OK, second push uploads nothing (1 listing call), 52 stand-in calls in all. DB: the 15-minute `teka-db-snapshot-job.sh` runs inside the LOST-SOURCE lab against a local bucket stand-in (see §2 for the run on this HEAD). No OVH endpoint was called | `EV/media/run.txt` §6; `EV/chain/lost-source-lab.log` |
| 6 | Isolated restore drill (real backup) + V2 disabled after restore | Real drill NEEDS-OWNER-AUTHORIZATION (fetch the real backup); local rehearsal VERIFIED-LOCALLY | **Change:** `teka_restore_rehearsal.py` now runs the broker's fixed V2 switches-off SQL + invariant (byte-identical copies, asserted) on the disposable restored copy and FAILS unless zero V2 switch is on and the canonical gate is closed. Recovery lab on this tree (sealed source built by the real migrator, fictional V2 learner rows, **every family switch ON**, real age + zstd): **169/169 checks**, including the new one: the drill copy was restored with **6 switches on**, then **0** after (0.06 s), 3 switch rows, 2 admitted households kept, `canonical_db() = false` (the copy reads `closed`). Media owner-side restore: pull from the S3 stand-in into a new dir (snapshot pinned), restore, byte compare with the snapshot and with the source: 2,492/2,492 files; restored DB dump identical | `EV/chain/recovery-lab.log` (line « restore drill (HOLD lane) »); `EV/media/run.txt` §7; unit tests `deploy/ovh/backup/tests/test_restore_unit.py` (17) |
| 7 | Emergency stop and V2 deactivation | VERIFIED-LOCALLY; production use is an owner action | On a local `canonical_rehearsal` DB with 5 fictional admitted households and every switch ON, the real operator CLI through a pty: **`revoke` one household 0.63 s** (admitted 5 → 4, `household_admitted = false`); **`switches --state off` 0.47 s** (release + foundation switches false); a second `off` is a no-op; `on` without an envelope is refused. SQL only: 0.056 s. `v2-disable` overlay close: shell scenarios (fake Docker) incl. stale-lock recovery, dbops-lock bypass, wrong-project refusal: part of the 937 passed. Times are local; they exclude SSH, sudo and human typing | `EV/stop/run.txt`; `EV/chain/sh-scenarios.log` |
| 8 | Monitoring query validation (TD-60) + R50 capture | SQL VERIFIED-LOCALLY; PromQL names checked against recorded names; LogQL / latency NEEDS-OWNER-AUTHORIZATION; R50 capture BLOCKED until 2026-12-12T15:40:00Z | `deploy/ovh/monitoring/teka_r50_capture.py`: 6 read-only SQL queries pass on the real schema (empty head DB and fixture DB). **Finding:** two 08.3 PromQL texts used cAdvisor names (`container_memory_working_set_bytes{name=~"teka.*"}`, `container_oom_events_total`); the recorded exporter is `ovh_container_*` and the Teka container is `tootiye-prod-web`: replaced (Q1–Q6 use only recorded names). LogQL and the p95 histogram are marked unverified. R50 capture: refuses before 2026-12-12T15:40:00Z on the real clock (exit 3, nothing written); fake clock refused outside test mode; with a test clock: 15:39:59Z refused, 15:40:00Z accepted but stamped `testMode` and never verifiable; partial history recorded as PARTIAL, never scaled. 8 unit tests OK | `EV/monitoring/validation.txt`, `EV/monitoring/query-catalog.json`; `deploy/ovh/monitoring/tests/test_r50_capture.py` |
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
| `python3 -I deploy/ovh/db/tests/test_migration_preflight.py`; `python3 -I deploy/ovh/monitoring/tests/test_r50_capture.py`; `python3 -I deploy/ovh/tests/test_protection_static.py` | 7 / 8 / 7 OK at `f6fe69a`; after the review fixes 8 / 8 / 7 OK, restore unit 17, coverage 8 | `EV/suites/final.txt` |
| `docker run --rm --network none --hostname vps-test -v "$W:/src:ro" --entrypoint bash postgres:17.11-bookworm /src/deploy/ovh/web/tests/test-teka-release.sh` | 937 passed, 0 failed, exit 0 | `EV/chain/sh-scenarios.log` |
| `docker run … teka-p082-r45-rehearsal:local /src/deploy/ovh/web/tests/rehearse-r45/run.sh` | 38 PASS / 0 FAIL, exit 0 | `EV/chain/r45/` |
| `python3 -I deploy/ovh/backup/tests/integration_recovery_docker.py --work … --node-modules … --node-image teka-p06c-rh-tools:e044179d6007` | 169/169, exit 0, 136.7 s | `EV/chain/recovery-lab.log` |
| `bash scripts/v2/phase05c-rehearsal/upgrade.sh run --v1-image sha256:f3000c6b… … --tools-image teka-p06c-rh-tools:e044179d6007` | verdict PASS, 80 steps, exit 0 | `EV/chain/upgrade/` |
| `bash docs/v2-phase07b1/qa/tools/run-integration.sh EV/chain/integration tests/integration/{v2-release,migrations,health-v2-objects,production-purpose,v2-pilot-family}.test.ts` | 4 files passed, 1 skipped; 81 passed / 21 skipped (production-purpose); exit 0, 40.6 s | `EV/chain/integration/` |
| `python3 -I deploy/ovh/backup/tests/integration_lost_source_docker.py …` | 52/52, exit 0, 45.5 s (chain 3, includes the 15-min snapshot job against a local bucket stand-in) |
| recovery lab rerun after the review fixes (chain 3, `63821dd`) | 169/169, exit 0, 134.6 s; Docker state before/after identical | `EV/chain/lost-source-lab.log` |

Kept as evidence: the first integration attempt exited 127 because this worktree had no `tools/test-runner/node_modules`
(`EV/chain/integration-FAILED-no-test-runner-modules/`). A symlink to the integration worktree's copy was added (untracked,
not committed) and the subset was rerun in chain 2.

**Caveat (substitute image):** both Docker labs used `teka-p06c-rh-tools:e044179d6007` (node v24.22.3), not the pinned
`sha256:0e2646ab…`, which is absent locally (same caveat as 08.3).

## 3. What only an owner-authorized session can verify

1. The live state: `releases/current`, free space, V1 image digest, the installed tool versions (RUNBOOK §10).
2. The preflight on `teka_production` (read-only role): head 0023, locks, sizes, V1 fingerprint before the migration.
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
| m5 R50 coarse export step could hide gaps | not fixed: the procedure asks for a 60 s step (G6 procedure); recorded as a limit |
| m6 protection test gaps | `network_mode`/`privileged`/host namespaces checked; `rehearse.sh` excluded explicitly (local rig) |

After the fixes: the preflight rehearsal was rerun on a fresh 0023 DB (`EV/preflight-r2/run.txt`: same outcomes; the
row-content digests of every public table are unchanged by 0024–0031) and the recovery lab was rerun in chain 3
(`EV/chain/progress3`: 169/169). The fixes themselves were not re-reviewed by a second fresh session.
