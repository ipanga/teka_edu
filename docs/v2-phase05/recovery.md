# TEKA V2 Phase 05: recovery runbook (isolated fictional runtime only)

Status (2026-12-05, local fictional runtime): **backup / restore rehearsal passed once** after two failed runs. **Source rollback (section 5) and partial-batch release (section 4) are still not rehearsed.** Nothing here is approved for production.

| Run | Outcome |
| --- | --- |
| 1 | 95 relations and 1195 media files restored identically; stopped at `authorization:context` (the script named a nonexistent `public.session`). Script defect, since corrected. |
| 2 | Stopped at `compare:source_changed_during_rehearsal`. That version did not record what changed; **cause unknown**. |
| 3 (`recovery-20261205t190056`) | Passed: see below. |

Run 3: 95 relations, 11394 rows, schema and ACL equal; source unchanged, no other source connection at the check; dump 0.19 s, restore 0.60 s; 1195 media files; 144 foreign keys, 0 orphans; 1311 pinned refs, 0 unresolved; 344 attempts, 3282 history events, no gaps, update refused; no attempt or history rows without context; with an existing unexpired session, own rows visible (1) and none of 343 other-household attempts; withdrawal removed the pointer and appended its event inside the transaction, and both were unchanged after the connection was killed before COMMIT. Interrupted staging (section 3): 4/4 kill points passed.

These timings are for this small local fixture and are not a production recovery-time estimate.

Scope: `127.0.0.1:45530`, database `teka_test_phase05_readiness`, media and runtime under the directory named by `/private/tmp/teka-v2-phase05-active`. Never backdate a clock, edit history, or point these tools at production.

## 1. Guard, then supervisor validation

    python3 -I docs/v2-phase05/recovery.py guard

No database connection. It sources `runtime-env.sh` (the supervisor reads that file first), requires every postgres URL to be `127.0.0.1:45530` on the source or maintenance database, and prints variable names, paths and a token. Assumed names: `DATABASE_ADMIN_URL` (override with `--admin-url-var`), `DATABASE_URL`, `TEKA_ENV`, `TEKA_V2_PILOT_MEDIA_ROOT`. The token changes if the script, the env file or the scratch path changes.

## 2. Backup and restore rehearsal

Stop the app and other writers first.

    python3 -I docs/v2-phase05/recovery.py rehearse --supervisor-token <token>

Creates `<scratch>/recovery-<UTC stamp>/` and database `teka_test_p05_restore_<UTC stamp>`; nothing is dropped or overwritten, and both are kept. Output: `report.json` (counts, digests, dump / restore / archive wall-clock), `source.dump` and `media.tar` (contain fictional data; mode 600), `private-errors.log` (may quote values; do not share).

Pass means: per-relation row counts and digests equal; source unchanged during the run; schema and database ACL equal; media hashes equal; no foreign-key orphan; every pinned media ref resolves; as `teka_app` without context no attempt rows are visible; history is contiguous and refuses update; a withdrawal killed before COMMIT (restore target only) leaves pointer and audit unchanged.

The context check uses an existing unexpired `auth_session` row and the application's three transaction-local settings (`teka.session_id`, `teka.user_id`, `teka.ctx_xact`), accepted only if `public.teka_ctx_user()` returns that user. It never creates or extends a session. `result: passed` does not by itself prove isolation: read `restoredRuntime.requestContext`. `ownAccess` and `otherHouseholdIsolation` are `PROVEN` or `NOT_PROVEN_<reason>`; zero other-household rows visible is vacuous when none exist.

If the run stops at `compare:source_changed_during_rehearsal`, `report.json` lists `sourceChangedRelations` and `otherSourceConnections`. Find the writer before rerunning.

Limits: same cluster, so roles and cluster loss are **not** rehearsed. `teka_app` is reached by `SET ROLE`, not by login or HTTP. One session is probed, not every household. The interrupted withdrawal runs as superuser: it exercises constraints and triggers, not editorial RLS or the API. An interrupted `pg_restore` is not tested. Each run keeps its restore database and output directory, including failed runs.

## 3. Interrupted staging

    python3 -I docs/v2-phase05/recovery-interrupt.py

No database. Synthetic media in a new temporary directory. A kill before the final rename must leave the prior manifest byte-identical, and a rerun with a new receipt must complete. Leftover unreferenced media or `.stage-*` files are expected; do not delete them from a live root during an incident.

## 4. Interrupted release

1. Stop publishing. Do not rerun blindly.
2. Media: if the manifest SHA-256 differs from the last receipt, the previous manifest is still live. Rerun staging with a **new** receipt path.
3. Editions: publication is one transaction per event, so a route holds the old or the new edition. A batch may be partly published: run `publish-batch.mjs` without `--publish` and compare the plan with the receipt (see `docs/v2-phase04/tools/PUBLISH-BATCH.md`). The partial-batch case is not tested here.

## 5. Exact rollback (procedure not yet rehearsed)

Record before any release: source commit, manifest SHA-256 plus a copy of the manifest, migration journal, and a rehearsal report.

- **Source:** extract the recorded commit into a new directory; never check out over the current worktree.

      git archive <commit> | tar -x -C "$(mktemp -d)"

- **Database:** migrations are forward only. `git diff --stat 56f88e8 91d77f1 -- src/server/db` printed nothing on 2026-12-05, so those commits share one schema. For any other pair, run that diff; if it is not empty, rollback compatibility is unknown: stop.
- **Content pointer:** never update `visible_edition` and never restore over a database. Withdraw, or publish a new edition version superseding the current one, through the editorial API. History and attempts stay.
- **Media:** keep all digest files. A previous manifest may replace the current one only if it still resolves every ref pinned by visible editions **and** by editions with attempts.

Smoke against prior source (manual, **untested**): install its locked dependencies in the extracted directory; load `runtime-env.sh`; change only the database name in `DATABASE_URL` to the restore target; point `TEKA_V2_PILOT_MEDIA_ROOT` at `media-restored`; start it on a free loopback port with the matching origin variable. Check: sign-in with a fictional account, `/api/v2/foundation` ready, one lesson per grade with its media, one earlier run still readable. Record each result separately.

Known risk to check first: an older source may reject newer activity kinds or a larger manifest (limits were raised in Phase 04). Equal migrations do not imply content compatibility.
