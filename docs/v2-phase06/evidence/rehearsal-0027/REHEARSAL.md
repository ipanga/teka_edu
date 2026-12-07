# Phase 05-C release + rollback rehearsal at migration 0027 (OPEN-GATES row "05-C release rehearsal at 0027")

Run 2026-12-07 16:14–16:23 UTC by Claude Code, as the second rehearsal run. It follows the fresh-context review `../review-06c/REVIEW-06C-REHEARSAL.md`, and what was done about each finding is in `../review-06c/REHEARSAL-DISPOSITION.md`. The first run, on 54850b8, is summarised at the end of this file.
Everything ran on local Docker with fictional data and local rehearsal keys. Nothing touched production, the VPS, a registry login or a real key.
**This is not an independent review.** The same author wrote the kit changes and ran them. No fresh-context reviewer has checked this second run.
**Scope:** the candidate was **79dff1416278a0b8f0e30f9f0f836b96107d55f3**, the head of `claude/v2-rehearsal-0027`. That is the integration head 0fa5627 plus kit and evidence commits only. It is **not** the final integrated tree: January is not merged. The OPEN-GATES row stays open until the same command (below) runs on the final release commit (review R-2).

## Result

| Part | Verdict | Failed | Not executed (by design) | PASS steps |
| --- | --- | --- | --- | --- |
| `run.sh run`: backup, migrate, learner data, signed release ops, emergency off, total loss and restore | PASS_WITH_BLOCKERS | none | `v1_rollback_exact_image` (the smoke rig covers it) | 72 |
| `run.sh smoke`: exact V1 image on a production-shaped DB at 0027 | PASS_WITH_BLOCKERS | none | `v2_progress_replay` (V1 has no V2 routes) | 30 |
| `operator.sh`: signed operator stage, then B2 (rollback tooling, restore, down script, forward recovery) | PASS_WITH_BLOCKERS | none | `b2_exact_v1_migrator_refusal` (the V1 migrator image is not archived) | 67 (29 `op_*`, 10 of them `op_neg_*`; 38 `b2_*`) |

Each verdict is PASS_WITH_BLOCKERS only because of the NOT_EXECUTED row beside it. Every executed step passed.
- Exit receipt `exit-receipt.json`: exit 0.
- Secret scan `secret-scan.json`: 47 generated secrets checked, 0 hits. The scan runs before hashing and its result is inside SHA256SUMS.
- Docker endpoint `docker-endpoint.json`: context `desktop-linux`, no `DOCKER_HOST`, kit clean (`kitDirty: []`), kit checkout head = candidate.

## Candidate and artifact identity

| Artifact | SHA-256 / ID |
| --- | --- |
| `git archive 79dff14` (exact tree, build context) | `3c1b894c5771ae1fc9dbb392100b6d9c5ab4f3f247b4b7dd7cde0ee06e50245e` |
| Candidate web image `teka-p06c-rh-web:79dff1416278` (runtime, linux/amd64, revision label = commit) | `sha256:8bd9924311d86bbdace4e9d9768df07bbf7a38566d54d7add28cd2025e90ca71` |
| Candidate production-migrator / operator image `teka-p06c-rh-operator:79dff1416278` (linux/amd64) | `sha256:377442b0c51f3b90097bdea985d2673a7b6d6b2da32553969d1abc229d1410bf` |
| Run-rig tools image `teka-p06c-rh-tools:79dff1416278`: candidate `deps` target plus `tools/test-runner` `npm ci`, built from the same archive (review R-8) | `sha256:8b81d156f57c5f5ae0fb5338ff92a6ed914c6544ce9d1662124edcf0b4409bf7` (linux/arm64, host-native) |
| Migration journal `meta/_journal.json` (28 entries, last `0027_v2_calendar_learning_days`) | `ae1bc7cf6b2a4fd663f54774f284269176818a4acbfb0319696cfd087323f4ed` |
| `0027_v2_calendar_learning_days.sql` (when 1797100000000) | `234eded089abcbc3331e6431fc95eb5c6053199c994d2ad96905a48a48b92fab` |
| `0026_v2_release.sql` | `cfd6a59128d79508d48f7f3c8c60bacdb9824c7fd79bbd38c55e16d05526d147` |
| `docs/v2-phase06/rollback-0027.sql` | `d12c3f64fb44f649d2b9aefd2d66689f5ba046f3ed74abb8d91a879c29e0f103` |
| `deploy/ovh/db/provision-teka-production.sql` | `c4472871bc3a63a35c4fac8c4b95f304ffda187e374cf87c8cb2ac816d0368d5` |
| Exact V1 image (manifest = image ID, release `17d3b785…`, linux/amd64) | `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d` |
| V1 OCI archive, re-hashed in this run, equal to the proof | `d297b05f172c38f9912d0ed72b618cba279e2cce85a3089696e71befe8ce2143` |

The migrations and the 0026/0027/down-script files are byte-identical to the 54850b8 run. The application images differ because the tree differs.
- `artifacts.json` lists every migration file hash and the other pinned files.
- `images.json` lists the layer digests.
- `kit-overlay.json` shows `differsFromCommit: false` for every kit file. The kit was committed before the run, so the overlay is the committed kit.

## Stage → result → evidence → hashes

Evidence paths are relative to the bulky directory `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/rehearsal-0027-2026-12-07-79dff14/`. Its `SHA256SUMS` covers 187 files and has SHA-256 `f0d91c7eaae6bd044ae32e5175c2e217d935b092293286dd025c7c4ac8af3afc`. Compact copies are in this folder.

| Requirement | Stage(s) | Result | Evidence | Hashes / facts |
| --- | --- | --- | --- | --- |
| Exact V1 rollback image identity | `v1check`, `v1_exact_identity`, `b2_v1_serving_on_migrated_db` | PASS (EXACT_VERIFIED) | `v1-gate.json`, `v1-archive.json`, `smoke/evidence/v1_exact_identity.json` | running container image = `sha256:f3000c6b…09ec7d`; archive `d297b05f…e2143` |
| Immutable application + migration artifacts | candidate.sh identity steps | PASS | `artifacts.json`, `images.json`, `kit-overlay.json`, `tools-image.json` | see the identity table |
| Migration application at 0027 (production migrator, pinned tag) | `prod_verify_empty`, `prod_migrate_fresh`, `prod_seal`, `prod_verify_v2_final`, `b2_db_head_is_expected_tag` | PASS | `smoke/log.txt`, `b2_db_head_is_expected_tag.json` | `migrate ok: applied 28, 28 recorded`; DB head = 0027 |
| Safe repeat (no-op) | `b2_newer_migrator_migrate_is_noop`, `…_repeat_is_noop` | PASS | `smoke/log.txt` | `migrate ok: applied 0, 28 recorded` twice; journal unchanged (`b2_journal_unchanged_by_tools`) |
| Wrong `--expect-final-tag`, both directions (R-12) | `b2_migrate_wrong_tag_refused` (0026), `b2_migrate_later_tag_refused` (`9999_not_in_this_tree`) | PASS | `b2_migrate_wrong_tag.txt`, `b2_migrate_later_tag.txt` | `refused: target_mismatch … nothing was changed`, both times |
| Changed applied digest; `--accept-changed-applied` escape hatch (R-12) | `b2_changed_applied_digest_refused`, `b2_changed_head_digest_refused`, `b2_accept_changed_applied_exact_only` | PASS | `b2_tamper_*.txt`, `b2_accept_wrong_list.txt`, `b2_accept_exact_list.txt` | `digest_mismatch` refused for 0026 and for the head. With 0026 tampered, a wrong list is refused and the exact list `0026_v2_release` is accepted with 0 pending. The digest was restored and the journal compared equal. |
| Run rig migration V1 tag → head | `migrate_all`, `migration_journal_prefix_and_append`, `facts_v2_least_privilege` | PASS | `run/evidence/j-*.json`, `facts_v2.json` | V1 start tag `0023_production_purpose` |
| **Learner data preservation (R-1)** | `learner_v1`, `learner_v1_rows_present_pre`, `learner_v1_identical_after_migration`, `learner_v2`, `learner_rows_present_after_v2`, `learner_identical_after_release_ops`, `v1_household_and_learning_identical_since_pre`, `learner_rows_present_restored`, `learner_v1_rows_present_point_a` | PASS | `learner_v1.json`, `learner_v2.json`, `run/evidence/fp-*.json` | see "Learner data" below |
| Signed operator workflow (local rehearsal Ed25519 keys, pinned key, real pty) | `op_*`: 29 steps, 10 of them `op_neg_*` negative guards | PASS | `smoke/evidence/op_*.{txt,result.json}` | approver key pin in `op_key_approver.json` (rehearsal key, deleted after the run) |
| Signed release ops on the rehearsal path | `rel_calendar`, `rel_publish_a/b`, `rel_invite_h1/h2/learner`, `rel_read_only`, `rel_write_on`, `rel_revoke_h2` | PASS | `run/evidence/rel_*.json` | — |
| Emergency V2 disablement | `rel_emergency_off`, `toggles_closed` (run); `op_exec_off_immediate`, `op_exec_off_final` (operator); `b2_forward_toggles_closed` | PASS | `run/evidence/toggles_off.json`, `smoke/evidence/op_exec_off_*.txt` | all four switches false afterwards; history kept; learner rows unchanged by it |
| Backup + integrity | `backup_a/_verify`, `backup_b/_verify`, `b2_backup_encrypted/_verified` | PASS | `run/backup-*.sha256`, `smoke/b2-backup-ciphertext.sha256` | B2 ciphertext `592726bb216a6df1a1184fb895bc412b9c143395e635866dc0e1d84c5c3e4b09`; wrong key refused |
| Restore into a fresh DB + checksum compare | run: `restored_equals_backup_b`, `point_a_equals_pre_deployment`; B2: `b2_restore_fresh_db`, `b2_restored_equals_backup_source`, `b2_restored_journal_equal` | PASS | `run/evidence/fp-*.json`, `smoke/evidence/b2-fp-*.json` (+ `.db` sidecars) | fp-pre = fp-point-a (file SHA `d3c07666…`). B2 entry = tools = restored = copy-down = forward (file SHA `ed00f429…`). The sidecars show the restore and copy reads came from `teka_p06c_restore` (oid 19539) and the others from `teka_production` (oid 16390). This answers R-3. |
| V1 app rollback on a DB at 0027 | smoke `v1_*` (readiness, edge, sign-up/in, household, child, history route); `b2_newer_migrator_verify_after_rollback`; `b2_v1_edge_revisit_after_operator` (R-13) | PASS | `smoke/evidence/v1_edge_*.json`, `b2_v1_edge_revisit_after_operator.json` | After the operator's V2 writes, the same adult signs in again and reads back its single household and child. The history route answers and another family stays 404. |
| 0027 emergency down script (on a restored copy only) (R-9) | `b2_down_0027_on_restored_copy`, `b2_down_0027_kept_all_rows` | PASS | `b2-down-0027-catalog.json`, `b2-fp-copy-down.json` | db `teka_p06c_restore`, journal 27, head = 0026 `when`, `lesson_edition_pilot_window` back, 0 triggers and 0 functions from 0027, 0026 table comment back, every row equal |
| Household / child data preserved | `v1_data_preserved_after_migration`, `v1_data_preserved_after_rollback`, `v1_household_and_learning_identical_since_pre`, `b2_household_rows_unchanged_by_operator`, `b2_household_rows_unchanged_by_b2`, `b2_v1_rows_not_lost_by_forward`, `b2_v2_rows_unchanged_by_forward` | PASS | fingerprints | e.g. smoke rig `public.household` 3 rows md5 `a226ea34…`, `child_profile` 4 rows `c9367a01…`, identical from operator end to after forward |
| Media integrity | `store_integrity_a`, `store_integrity_ab`, `restored_store_integrity`, `op_exec_publish` | PASS | `run/evidence/make_package_*.json`, `smoke/evidence/op_package_a.json` | verified read-only before and after total loss |
| Forward recovery after rollback | `b2_forward_deploy`, `b2_forward_verify`, `b2_journal_unchanged_by_forward` | PASS | `smoke/log.txt` | candidate web `sha256:8bd99243…ca71` ready on the same DB, journal unchanged |
| 0027 learning-day trigger refuses a non-learning date (R-14) | inside `learner_v2` | PASS | `learner_v2.json` | as the migrator, an edition on Sunday 2026-12-06 is refused: `lesson_edition_learning_day` / 23514 (rolled back) |
| RTO / RPO (fixture only, not production) | `run` | measured | `run-summary.json` | RTO 10688 ms, RPO window 935 ms |

### Learner data (review R-1)
How the rows were written: through the **real route handlers in process, as the application role `teka_app`**, against the run rig's database. Nothing was inserted with SQL. The rehearsal spec is `scripts/v2/phase05c-rehearsal/learner.rehearsal.ts`, run by the candidate's own vitest in the candidate tools image.
- **V1 phase**, with the database at the V1 tag 0023 and before deployment:
  - Two provisioned staff publish the synthetic September month through the editorial rehearsal flow.
  - A fictional parent creates a household with two children.
  - With the learning clock on 2026-09-03, one child completes a lesson and the other starts one and stops after one event.
  - The clock row is then removed.
  - Result: `learning_session` 2 (1 completed, 1 in progress), `activity_event` 8, `session_day_binding` 2.
- **V2 phase**, with the database at 0027 and V2 on for invited households:
  - The household is invited (`rel_invite_learner`) and the child is enrolled in PS.
  - The child plays the latest visible edition to completion, then opens a replay bound to that run's key and leaves it in progress.
  - Result: `lesson_attempt` 2 (1 completed, 1 in progress), `attempt_event` 12, `child_grade_enrollment` 1.

Row counts and md5 by stage:

| Relation | pre (0023) | migrated (0027) | after V2 learner | after publish B + revoke + emergency off | restored (total loss) | point A (pre-deployment restore) |
| --- | --- | --- | --- | --- | --- | --- |
| `public.learning_session` | 2 `0331171f` | 2 `0331171f` | 2 `0331171f` | 2 `0331171f` | 2 `0331171f` | 2 `0331171f` |
| `public.activity_event` | 8 `39a4f913` | same | same | same | same | same |
| `public.session_day_binding` | 2 `6acf7011` | same | same | same | same | same |
| `teka_v2_pilot.lesson_attempt` | (no schema) | 0 | 2 `572b0293` | 2 `572b0293` | 2 `572b0293` | (no schema) |
| `teka_v2_pilot.attempt_event` | (no schema) | 0 | 12 `267c7d56` | same | same | (no schema) |
| `teka_v2.child_grade_enrollment` | (no schema) | 0 | 1 `c256ebcb` | same | same | (no schema) |

Limits of this coverage, stated plainly:
- The learner rows live in the **run** rig. In that rig the "rollback" is the release-level one (emergency off, revoke, V2 disabled), plus total loss and restore, and the restore to the pre-deployment point A.
- The **smoke/B2** rig, with the exact V1 image on a sealed `canonical_production` database at 0027, holds **no** learner rows. Its `learning_session` and `lesson_attempt` stay at 0 rows in every B2 fingerprint. That database is sealed for production content: V1 lessons there need real owner-accepted content, and V2 attempts there need a production-shaped V2 family session, which the sealed rig does not provide.
- So "exact V1 image serves a database holding V1 + V2 attempts" is **not** shown. What is shown:
  - learner rows survive migration, release operations, emergency off, backup and restore;
  - the exact V1 image serves a 0027 database, and its tools do not change rows.
- No V1 `observation` rows were seeded.
- The V2 sign-in writes `auth_session` / `auth_rate_limit` / `audit_event` / `mail_outbox` rows, so after rollback the strict "no changed row" check now covers `public.*` from the post-learner fingerprint onward. Against the pre-deployment state, the household and V1 learning relations are checked for equality.

### Not executed / not covered
- `b2_exact_v1_migrator_refusal`: the exact V1 migrator image is not archived.
- `v2_progress_replay` in the smoke rig: V1 has no V2 routes. V2 replay is exercised in the run rig (`learner_v2`).
- Not covered: real Compose and `teka-release.sh` locking, Traefik, Cloudflare, WireGuard, mail, production volume and timing. amd64 images ran under emulation on an arm64 host (R-16).
- Build note: the images were built from the archive, mostly from the local build cache. Image IDs are content-addressed. A `--no-cache` reproducibility rebuild (R-15) was not done.

## Kit changes since the first run (commits efa37d5, 4eb16e3, 79dff14)
- R-1: `learner.rehearsal.ts` and the learner steps in `run.sh`. The 05-C `progress_write` placeholder is gone.
- R-3: `.db` sidecar on every fingerprint and journal read. B2 asserts the database name for the copy and for production.
- R-4: `evidence.py fp-equal/fp-subset PREFIX` fails when the prefix matches no relation. New `fp-nonempty`.
- R-5: `candidate.sh` refuses a non-empty `--out`.
- R-6: it refuses a dirty kit unless `--allow-dirty-kit`, which writes `kit-dirty.diff`, and records `kitCheckoutHead`.
- R-7: `docker_endpoint_guard` in `run.sh` (both rigs) and `candidate.sh`, which also records `docker-endpoint.json`.
- R-8: the tools image is built from the candidate archive.
- R-9: catalog check of the down script.
- R-11: the secret scan writes `secret-scan.json` into the evidence before hashing. A hit quarantines the directory (`go-rwx`, `QUARANTINED-SECRET-FOUND`, exit 20). A scan error quarantines with `QUARANTINED-SCAN-FAILED` and exits 21.
- R-12: later-tag and accept-changed cases.
- R-13: revisit probe.
- R-14: refused Sunday edition.

## Re-run on another commit (review R-2: the final integrated tree with January)

    cd /Users/Apple/.codex/worktrees/teka-v2-rehearsal/teka_edu   # or any checkout holding this kit and the commit
    git status --porcelain scripts/v2/phase05c-rehearsal         # must be empty (the script refuses a dirty kit)
    C=<final release commit>; OUT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/rehearsal-0027-$(date +%F)-${C:0:7}
    TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days nohup \
      bash scripts/v2/phase05c-rehearsal/candidate.sh "$C" --out "$OUT" > "$OUT.driver.log" 2>&1 &
    # then read $OUT/exit-receipt.json and $OUT/secret-scan.json; do not rerun while $OUT/.lock exists or teka-p06c-rh-* resources exist

The commit must be present in the repository. `--out` must not exist or must be empty. The script refuses before doing anything if:
- the commit's journal does not end at the expected tag;
- the Docker endpoint is not local;
- the kit is dirty.

If the final tree adds a migration, set `TEKA_RB_EXPECT_FINAL_TAG` to its tag. The B2 down-script check is specific to 0027 and would need review. A run takes about 9 minutes with a warm build cache.

## Final-tree run (review R-2 closed): d0d327e, 2026-12-07 21:12–21:19 UTC

Candidate `d0d327eb8d726b6d69d0e0fd79d6188e788a68b4` (the integrated Phase 06-C tree with January 2027, the final-fix
set F-1…F-4 and the integrated regression evidence), expected final tag `0027_v2_calendar_learning_days`.

| Stage | Verdict | Failed | Steps passed | Not executed (structural, as in earlier runs) |
| --- | --- | --- | --- | --- |
| `run.sh run` | PASS_WITH_BLOCKERS | none | 72/72 (RTO 10817 ms, RPO 953 ms) | `v1_rollback_exact_image` (covered by the smoke rig) |
| `run.sh smoke` (exact V1 image on a database at 0027) | PASS_WITH_BLOCKERS | none | 30/30 | `v2_progress_replay` |
| `operator.sh` (signed operator + B2) | PASS_WITH_BLOCKERS | none | 67/67 | `b2_exact_v1_migrator_refusal` |

- V1 gate `EXACT_VERIFIED`: image `sha256:f3000c6b…ec7d`, linux/amd64, attested revision 17d3b785, archive
  `sha256:d297b05f…e2143`.
- Secret scan: 47 secrets checked, 0 hits (with the F-4 minimum-count rule). Docker endpoint guard (F-2) passed.
- Evidence: `teka_edu-evidence/rehearsal-0027-2026-12-07-d0d327e-r2/`, SHA256SUMS SHA-256 `c0813241…e2e4`
  (full: `c08132419714b1887516f89d5eb69cfe8bddb3662c12ac4cac447fda2b48122e`).
- First attempt at 21:08 (`…-d0d327e/`, kept): exit 14 before any stage, `image_not_present_locally`. The exact V1
  image had left the local Docker store since run 2. It was restored with `docker load` from the local archive after
  re-hashing it (`d297b05f…`, unchanged); the loaded ID equals the attested ID. No pull, registry or network access.
  The kit's refusal to use any other image worked as designed.

## Earlier runs (kept for the record)
- **54850b8** (first run, 15:24–15:32 UTC): exit 0. PASS counts 61 / 30 / 62. No learner rows, which is review R-1. Evidence is in `…/rehearsal-0027-2026-12-07/`, whose SHA256SUMS has SHA-256 `afda0131…a6702`. The fresh-context review covers that run.
- **efa37d5**: run rig FAIL at `learner_v1`, because vitest tried to write its cache in the read-only tree. Operator B2 FAIL at the first R-13 probe, because V1 allows only one household per adult (409); it was replaced by the read-back probe. The secret scan crashed, because a `chmod` line had been placed inside the scan's heredoc, and was reported as a quarantine. Evidence directory `…-efa37d5/` (quarantined).
- **4eb16e3**: all three rigs PASS_WITH_BLOCKERS with 0 failed. The secret scan then crashed (`NameError: json`) and was misreported as a secret hit, so the evidence directory `…-4eb16e3/` is quarantined (exit 20). 79dff14 fixed the scan and separated scan failure (exit 21) from a hit.
