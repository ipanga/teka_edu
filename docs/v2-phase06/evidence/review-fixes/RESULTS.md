# Phase 06 review fixes: local results (2026-12-07)

Code under test: commits e927432 and 7c040f5 on `claude/v2-phase06-candidate` (standalone built from 7c040f5, clean
tree). Local only: test cluster 127.0.0.1:45530, disposable databases, nothing pushed, nothing deployed, no production
access of any kind. Self-tested by the implementing agent; **no fresh-context review of these fixes**.

## Commands and results

| Check | Command | Result |
|---|---|---|
| Unit | `npm run -s test:unit` | 65 files, 1558 tests passed |
| Types | `npm run -s typecheck` | exit 0 |
| Lint | `npm run -s lint` | exit 0 |
| Integration (targeted) | `npm run test:integration -- --reporter=verbose` on `v2-calendar-learning-day`, `v2-calendar-learning-day-apply` (new), `v2-pilot-editorial`, `v2-pilot-storage` | 4 files, 37/37 passed, incl. the new R-03/R-04 filter test and the three R-09 tests (`integration-verbose.txt`); each file created and dropped its own `teka_test_<label>_<hex>` database (database list identical before and after) |
| Build | `/private/tmp/teka-p06-final/build.sh` | exit 0, HEAD 7c040f5, no uncommitted change |
| Filtered list (R-03/R-04) | read-only GETs as a fictional editorial owner on `teka_test_p06_final` (201 editions) | no filter 201, not truncated, ascending (first 2026-09-01, last 2026-12-31); `month=2026-09/10/12` 69/66/66; `month=2026-12&grade=GS` 22; `date=2026-12-31&grade=GS` 1; unknown key 0; `month=2026-13`, `date=2026-19-39`, `date` without grade, unknown parameter: 400 `validation_failed` (`filter-check.txt`) |
| Month picker | server-rendered `/pedagogie/pilote` (default, `?mois=2026-12`, `?mois=2026-09`) | 200; heading names the month, 3 month links, 69 / 66 / 69 rows; default = month of the server's fixture day (unset: 2026-09-03) (`page-check.txt`). Visual check in a browser: not done |
| Publish verify | `run-publish.sh <month> <1-5> verify` (plan only) | December 1-5 and October 1-5: all exit 0, every row `already_published` (66 + 66), "edition lookups: exact" (`publish-verify/`) |
| Child preview pass | `child-preview.sh … --db teka_test_p06_final --day 2026-10-09 --port 4397 --check` | exit 0: `/` 200, unauthenticated child page 303 to `/connexion`, `/api/health/ready` 200 (`child-preview-pass.txt`, child ids redacted) |
| Child preview must fail | the same with a copy of the script pointed at a wrong child path, a wrong port, a wrong readiness path | exit 1 each (404 / 000 / 404), server stopped each time (`child-preview-fail.txt`) |
| Child preview refusals | `SMTP_HOST=smtp.example.org` in the env file; `--day 2026-19-39` | refused before any start (`child-preview-refusals.txt`; exit 2 recorded for the date case) |
| Rollback re-rehearsal (R-13) | `/private/tmp/teka-p06b-review/rollback-rehearsal.sh`, fresh clones `teka_test_p06b_rb_{clean,dec,hash}` | A (0026 clone, migrate new 0027, down): exit 0, catalog and data state after down IDENTICAL to 0026, re-migration catalog IDENTICAL to the first 0027 catalog. B (clone of `teka_test_p06_final`, December editions): refused (exit 3, explicit non-September message), catalog and state unchanged. C (journal hash set to the pre-fix 0027 digest): refused (exit 3, digest message), unchanged. All three clones dropped (`rollback/`) |

## Environment changes made on disposable resources

* `teka_test_p06_final`: the earlier fictional publisher session had expired; old session files moved to
  `/private/tmp/teka-p06-final/expired-2026-12-07b/`; `seed-staff.sh` created a new fictional editorial owner (one
  `staff_role_grant`, pilot toggles on, as before). The Mailpit container `teka-v2-phase04-mailpit-qa` was started for
  that and stopped again.
* `/private/tmp/teka-p06-final/standalone` rebuilt from 7c040f5 (previous build head kept in `prev-review-fixes/`).
* Every app process started on 4397 was stopped; the review server on 4391 was not touched.

## Not run

* Production: nothing (no migrate, no inspection). `prodops migrate --expect-final-tag` is unit-tested only; the 05-C
  release rehearsal (`scripts/v2/phase05c-rehearsal/`) was **not** re-run and must be before any release.
* The publish tools' legacy fallback (server without `filters`) was not exercised against an old server.
* The full integration suite (only the 4 files above).
* The 42501 path of `assignment_learning_day` for a non-owner writer with a table grant (documented from the code and
  the privilege test, not executed).
* Browser rendering of the month picker; WebKit/Chromium probes were not re-run.

## Second review (fresh-context AI review of 2f1883a..8d4bd33: no blocker, no major), fixes 2026-12-07

| Finding | Change |
|---|---|
| R1 | `planMigrationTarget` refuses (`digest_mismatch`) an applied migration whose recorded digest differs from the tree's file, unless `--accept-changed-applied=<tag,...>` lists exactly the mismatched tags (any other list refused). Documented in `deploy/ovh/RUNBOOK.md`. `teka_test_p06_final` (applied from earlier 0026/0027 files) would now be refused, as intended. |
| R2 | A head digest mismatch with nothing pending is refused at planning time, whatever the override; `run.ts` header: head "verified after the run". |
| R3 | `run.sh` documents `TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days` for this tree and that the B2 labels assume 0026; README and OPEN-GATES record that the 05-C rehearsal (incl. the V1-image rollback at 0027) must be re-run before any release. Not run. |
| R4 | `--expect-final-tag <tag>` added to `teka_backup_receipt.py` output (+ `test_receipt.py`), `deploy/ovh/backup/README.md`, `deploy/ovh/PRODUCTION_PURPOSE.md`. |
| R5 | 0027 `calendar_day_refusal`: inverted vacation or inverted range → `calendar_settings_invalid`. New 0027 SHA-256 `234eded089abcbc3331e6431fc95eb5c6053199c994d2ad96905a48a48b92fab`; rollback pin and its unit test updated. |
| R6 | The journal's last entry must carry the greatest `when`. |
| R7 | `child-preview.sh`: a valued flag given last (or followed by another flag) dies with "<flag> needs a value" (exit 2) (`second-review/child-preview-trailing-flag.txt`). |

Results:

* Unit 65 files / 1558 tests passed; typecheck exit 0; lint exit 0; `deploy/ovh/backup/tests/test_receipt.py` 12 OK.
* Integration (targeted, verbose): the same 4 files, 37/37 passed, incl. the R5 test (`second-review/integration-verbose.txt`).
  The reviewer's parity script was added temporarily in the same run but failed to load (it relied on vitest globals:
  `beforeAll is not defined`); after adding the vitest import it was re-run alone and passed. The temporary file was
  removed from the tree; no database was left behind.
* Parity (reviewer's script, own copy `/private/tmp/teka-p06b-review/parity.test.ts`): **305 rows, 0 mismatches**, 213
  learning days; `vacEndBeforeStart` now `calendar_settings_invalid`; journal hash = the new digest
  (`second-review/parity-out.txt`).
* Rollback re-rehearsal on fresh clones (`second-review/rollback/`): A clean exit 0, catalog and data identical to 0026,
  re-migration identical; B December refused (exit 3), unchanged; C old digest refused (exit 3), unchanged. Clones
  dropped.
* Not re-run after the second review: the end-to-end server checks (filtered list, publish verify, child preview
  --check); the code they exercise did not change except the child-preview argument parsing (tested above) and the 0027
  function (covered by integration, parity and rollback). No fresh-context review of the second-review fixes.
