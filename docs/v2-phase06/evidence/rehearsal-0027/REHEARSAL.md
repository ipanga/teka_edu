# Phase 05-C release + rollback rehearsal at migration 0027 (OPEN-GATES row "05-C release rehearsal at 0027")

Run 2026-12-07 15:24–15:32 UTC by Claude Code. Local Docker only, with fictional data and local rehearsal keys. Nothing touched production, the VPS, a registry login or a real key.
**This is not an independent review.** The author of the kit adaptations also ran them. No fresh-context reviewer has checked this run yet.
Scope: this run used the candidate **54850b87238c651c361919a3fcacd0b45fa8a756** (branch tree at `54850b8`). It does not cover the final integrated tree: the January merge has not happened yet. Re-run on that tree (command below) before any release.

## Result

| Part | Verdict | Failed | Not executed (by design) |
| --- | --- | --- | --- |
| `run.sh run` (backup/migrate/signed release ops/total loss + restore) | PASS_WITH_BLOCKERS | none | `progress_write`, `v1_rollback_exact_image` (done in smoke) |
| `run.sh smoke` (exact V1 image on a production-shaped DB at 0027) | PASS_WITH_BLOCKERS | none | `v2_progress_replay` (V1 has no V2 routes) |
| `operator.sh` stage + B2 (signed operator, rollback tooling, forward recovery) | PASS_WITH_BLOCKERS | none | `b2_exact_v1_migrator_refusal` (V1 migrator image not archived) |

Every verdict is PASS_WITH_BLOCKERS only because of the NOT_EXECUTED rows listed. Every executed step passed. The `steps` of the summaries hold 61 (`run`), 30 (smoke) and 62 (operator + B2) PASS records, setup included. The exit receipt is `exit-receipt.json` (exit 0).

## Candidate and artifact identity

| Artifact | SHA-256 / ID |
| --- | --- |
| `git archive 54850b8` (exact release tree, build context) | `47764a2e7d6a76a0f0873eab998dd0f329b9c7e9fd983cd4ddc91c8634d32b98` |
| Candidate web image `teka-p06c-rh-web:54850b87238c` (runtime, linux/amd64, revision label = commit) | `sha256:c44e69b2558315efeb94282de06516d0f3a305025557ef85e1834a10e4fdd27c` |
| Candidate production-migrator / operator image `teka-p06c-rh-operator:54850b87238c` (linux/amd64) | `sha256:1f1e50934f331d3f281a4ca2c85cf35f46b54e819e698cc084d78b8b5e141d97` |
| Migration journal `meta/_journal.json` (28 entries, last `0027_v2_calendar_learning_days`) | `ae1bc7cf6b2a4fd663f54774f284269176818a4acbfb0319696cfd087323f4ed` |
| `0027_v2_calendar_learning_days.sql` (when 1797100000000) | `234eded089abcbc3331e6431fc95eb5c6053199c994d2ad96905a48a48b92fab` |
| `0026_v2_release.sql` | `cfd6a59128d79508d48f7f3c8c60bacdb9824c7fd79bbd38c55e16d05526d147` |
| `docs/v2-phase06/rollback-0027.sql` | `d12c3f64fb44f649d2b9aefd2d66689f5ba046f3ed74abb8d91a879c29e0f103` |
| `deploy/ovh/db/provision-teka-production.sql` | `c4472871bc3a63a35c4fac8c4b95f304ffda187e374cf87c8cb2ac816d0368d5` |
| Exact V1 image (manifest = image ID, release `17d3b785…`, linux/amd64) | `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d` |
| V1 OCI archive, re-hashed this run, equals the proof | `d297b05f172c38f9912d0ed72b618cba279e2cce85a3089696e71befe8ce2143` |

`artifacts.json` lists every migration file hash and the other pinned files. `images.json` lists the layer digests.

## Stage → result → evidence → hashes

Evidence paths are relative to the bulky directory `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/rehearsal-0027-2026-12-07/`. Its `SHA256SUMS` (155 files) has SHA-256 `afda01310997c57e8edba39f95067b520df2ff71ba17e91a9805b5a76f1a6702`. Compact copies are in this folder.

| Requirement | Stage(s) | Result | Evidence | Hashes / facts |
| --- | --- | --- | --- | --- |
| Exact V1 rollback image identity | `v1check`, `v1_exact_identity`, `b2_v1_serving_on_migrated_db` | PASS (EXACT_VERIFIED) | `v1-gate.json`, `v1-archive.json`, `smoke/evidence/v1_exact_identity.json` | running container image = `sha256:f3000c6b…09ec7d`; archive `d297b05f…e2143` |
| Immutable application + migration artifacts | driver steps 2–4 | PASS | `artifacts.json`, `images.json`, `kit-overlay.json` | see the identity table; image revision label = `54850b87…a756` for both |
| Migration application at 0027 (production migrator, pinned tag) | `prod_verify_empty`, `prod_migrate_fresh`, `prod_seal`, `prod_verify_v2_final`, `b2_db_head_is_expected_tag` | PASS | `smoke/log.txt`, `b2_db_head_is_expected_tag.json` | `migrate ok: applied 28, 28 recorded`; DB head created_at 1797100000000, hash `234eded0…fab` |
| Safe repeat (second run is a no-op) | `b2_newer_migrator_migrate_is_noop`, `b2_newer_migrator_migrate_repeat_is_noop`, `prod_curriculum_replay` | PASS | `smoke/log.txt` | `migrate ok: applied 0, 28 recorded` (twice); journal identical (`b2_journal_unchanged_by_tools`) |
| New guard: wrong `--expect-final-tag` refused | `b2_migrate_wrong_tag_refused` | PASS | `b2_migrate_wrong_tag.txt` | `refused: target_mismatch … ends at 0027…, not at the expected 0026_v2_release`; journal unchanged |
| New guard: changed applied-migration digest refused | `b2_changed_applied_digest_refused` (0026 row), `b2_changed_head_digest_refused` (0027 head) | PASS | `b2_tamper_applied.txt`, `b2_tamper_head.txt` | `refused: digest_mismatch` both; the original digest was put back and the journal compared equal |
| Run rig migration V1 tag → head (dev migrator path) | `migrate_all`, `migration_journal_prefix_and_append`, `facts_v2_least_privilege` | PASS | `run/evidence/j-*.json`, `facts_v2.json` | V1 start tag `0023_production_purpose` (observed) |
| Signed operator workflow (local rehearsal Ed25519 keys, pinned key, real pty) | `op_*` (28 steps incl. 8 negative guards) | PASS | `smoke/evidence/op_*.{txt,result.json}`, `op_env_*.json` | approver key pin in `op_key_approver.json` (rehearsal key, deleted after the run) |
| Signed release ops on the rehearsal path | `rel_calendar`, `rel_publish_a/b`, `rel_invite_*`, `rel_read_only`, `rel_write_on`, `rel_revoke_h2` | PASS | `run/evidence/rel_*.json` | — |
| Emergency V2 disablement | `rel_emergency_off` + `toggles_closed` (run); `op_exec_off_immediate`, `op_exec_off_final` (operator); `b2_forward_toggles_closed` | PASS | `run/evidence/toggles_off.json`, `smoke/evidence/op_exec_off_*.txt` | all four switches false afterwards; history kept (`history_after_off`) |
| Backup + integrity | `backup_a/_verify`, `backup_b/_verify`, `b2_backup_encrypted/_verified` | PASS | `run/backup-*.sha256`, `smoke/b2-backup-ciphertext.sha256` | B2 ciphertext `26470e5a7bd1f8695e9d9ac1941b7ec61305c62230f40940dccac44c77276f5c`; 1738 archive entries; wrong key refused |
| Restore into a fresh DB + checksum compare | `restore_data` → `restored_equals_backup_b`; `restore_point_a` → `point_a_equals_pre_deployment`; `b2_restore_fresh_db` → `b2_restored_equals_backup_source`, `b2_restored_journal_equal` | PASS | `run/evidence/fp-*.json`, `smoke/evidence/b2-fp-*.json` | fp-pre = fp-point-a `3a26b686…ef84`; B2 entry = tools = restored = forward `f1a895f1…1ecc` |
| V1 app rollback with compatible DB tooling (V1 on a DB at 0027) | smoke `v1_*` (readiness, edge, sign-up/in, household, child, history route); `b2_newer_migrator_verify_after_rollback` | PASS | `smoke/evidence/v1_edge_*.json`, `smoke/log.txt` | candidate migrator `verify ok: 28 migration(s) recorded` while V1 serves |
| 0027 emergency down script (on a restored copy only) | `b2_down_0027_on_restored_copy`, `b2_down_0027_kept_all_rows` | PASS | `smoke/log.txt`, `b2-fp-copy-down.json` | journal 27, `lesson_edition_pilot_window` back, functions gone, every row equal (`f1a895f1…`) |
| Historical household/child data preserved | `v1_data_preserved_after_migration`, `v1_data_preserved_after_rollback`, `v1_fixture_rows_preserved`, `b2_household_rows_unchanged_since_smoke`, `b2_v1_rows_not_lost_by_forward`, `b2_v2_rows_unchanged_by_forward` | PASS | fingerprints above | e.g. `public.household` 3 rows md5 `d4ffca66…`, `child_profile` 4 rows `0749853b…`, `child_enrollment` 4 rows `b62f96e7…`, identical from post-V1 smoke to after forward deploy |
| Media integrity | `store_integrity_a`, `store_integrity_ab`, `restored_store_integrity`, `op_exec_publish` | PASS | `run/evidence/make_package_*.json`, `smoke/evidence/op_package_a.json` | manifests A `ad481b37…4802`, B `f5aa78bd…2bb0`, verified read-only before and after total loss |
| Forward recovery after rollback (re-release candidate) | `b2_forward_deploy`, `b2_forward_verify`, `b2_journal_unchanged_by_forward` | PASS | `smoke/log.txt` | candidate web `sha256:c44e69b2…d27c` ready on the same DB, no V2 settings, journal unchanged |
| RTO / RPO (fixture only, not production) | `run` | measured | `run-summary.json` | RTO 10495 ms, RPO window 869 ms |

### Not executed / not covered
- `progress_write` / `v2_progress_replay`: learner attempts need the V2 app with a family session. The fixture has no V1 `learning_session` rows and no V2 `lesson_attempt` rows. "Attempt" data preservation is therefore **not** shown. Household, child, enrolment, invitation, membership and the V2 operator rows are shown.
- `b2_exact_v1_migrator_refusal`: the exact V1 migrator image is not archived.
- Not covered: real Compose and `teka-release.sh` locking, Traefik, Cloudflare, WireGuard, mail, production volume and timing.
- Build note: both images were built with `docker build --platform linux/amd64` from the archive. Most layers came from the local build cache. Image IDs are content-addressed, so cache reuse does not change what was tested.

## Adaptations to the 05-C kit (commit on `claude/v2-rehearsal-0027`)

1. **Parametric names and labels** (`run.sh`, `operator.sh`). These are `TEKA_RH_RUN_PREFIX`, `TEKA_RH_SMOKE_PREFIX`, `TEKA_RH_RUN_LABEL_KEY` and `TEKA_RH_SMOKE_LABEL_KEY`, each validated by a regex. The defaults are the 05-C names. This run used `teka-p06c-rh-run-*` / `teka.p06c.rh.run` and `teka-p06c-rh-sm-*` / `teka.p06c.rh.sm`, so no other rig could be touched. The `10.20.0.0/24` subnet and the pinned `10.20.0.2` stay as they were: the production migrator pins that endpoint. No host port is published, so the 4420–4429 range was never needed.
2. **Parametric images.** `TEKA_RH_OPERATOR_IMAGE` sets the image used by smoke `prodops` and the operator stage. `TEKA_RH_CANDIDATE_WEB_IMAGE` sets the B2 forward image. Both are needed so the run uses images built from the candidate commit rather than the 05-C builds (30ce3b33 / 0790fb8f). The operator-image name regex now also accepts `teka-pNNc-rh-operator`.
3. **`tty-drive.py --lab-network`.** The lab network is now validated (`teka-pNNc-…-db` only) instead of hard-coded, because of adaptation 1. The other guards are unchanged.
4. **B2 at 0027.** The step `b2_v1_serving_on_0026` was renamed `b2_v1_serving_on_migrated_db`, because the database is now at the pinned tag. These checks were added: `b2_db_head_is_expected_tag`, a repeat no-op, a wrong-tag refusal, changed-digest refusals for an applied file and for the head (the guard added since 05-C), restore into a fresh database, the 0027 down script on the restored copy, `prodops verify` after forward, household-relation equality, and toggles closed. Nothing was weakened, and no production guard was edited or bypassed.
5. **`candidate.sh` (new).** The whole rehearsal now runs on an exact commit. The work tree is `git archive <commit>` with the kit overlaid; the kit's hashes and `differsFromCommit` are in `kit-overlay.json`, and the kit is not part of either image. The script also builds the images and records hashes, re-hashes the V1 archive, runs `run` and then `operator.sh all`, copies evidence after a secret scan (47 secrets checked, 0 hits), and writes `SHA256SUMS` and the exit receipt.
6. Not changed: `stages.ts`, `operator-materials.ts`, `rollback-probe.mjs`, `evidence.py`. Edition dates already come from eligible calendar days, so 0027's learning-day triggers accepted them.

## Re-run on another commit (e.g. the final integrated tree with January)

    cd /Users/Apple/.codex/worktrees/teka-v2-rehearsal/teka_edu   # or any checkout holding this kit and the commit
    OUT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/rehearsal-0027-$(date +%F)-<sha12>
    TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days nohup \
      bash scripts/v2/phase05c-rehearsal/candidate.sh <commit> --out "$OUT" > "$OUT.driver.log" 2>&1 &
    # then read $OUT/exit-receipt.json (do not rerun while $OUT/.lock exists or teka-p06c-rh-* resources exist)

The commit must be present in the repository. The script refuses before doing anything if that commit's journal does not end at the expected tag. About 8 minutes with a warm build cache.
