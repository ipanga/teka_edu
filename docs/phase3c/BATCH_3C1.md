# Batch 3C.1 — curriculum projection, calendar, competency references (handoff note)

> **Current status (updated in C5, 2026-10-28):** commit `8108b1f` was pushed on 2026-10-28 with the 3C branch (`origin/codex/phase3c-learning-engine`, head `de4fb7b`). The exact-head CI of `de4fb7b` (run 40607242298) succeeded. Final report (scoped local verdict PASS WITH BLOCKERS): [`../../TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md`](../../TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md). No owner acceptance.
>
> **Status as updated in 3C.4 (2026-10-27; history):** after Codex's independent review, batch 3C.1 (with its fix-02 correction below) was **committed locally** as `8108b1f76c2c038b25efdda427e9664452bd6772` « Integrate versioned curriculum and academic calendar », **not pushed**; migrations 0009–0010 are applied and frozen. The historical notes below keep the wording of their time. No phase PASS and no owner acceptance.
>
> Claude Code CLI, task `phase3c-batch1-01`, 2026-10-27. Self-verified, **not committed** at that time, awaiting Codex's independent batch review. No phase or batch PASS is claimed here. Private evidence: `/private/tmp/teka-phase3c-audit/phase3c-batch1-01-result.json`.

## What was built

| Area | Files |
|---|---|
| Isolated C stack | `compose.phase3c.yaml` (project `teka-edu-phase3c`, 127.0.0.1 ports 3002/5435/8027/1027, volumes `teka-edu-phase3c-*`); `scripts/setup-env.mjs --phase3c` (strict flags; `.env.phase3c` 0600, never overwritten). Only `db`, `mailpit` and the one-shot `tools`/`migrate` containers were run; no C app |
| Schema | `0009_curriculum_projection.sql` (drizzle-kit generated from `src/server/db/schema/curriculum.ts`), `0010_curriculum_invariants_and_grants.sql` (hand-written: id format, immutability for every role, insert only into an unsealed revision, one-time seal with SQL whole-projection validation and digest, deferred "no unsealed commit", runtime SELECT only + self-check). Journal: 9 old entries byte-exact, 2 appended |
| Importer | `src/server/curriculum/{csv,source,build}.ts` (pure: strict RFC 4180, pins, validated build, inverse rebuilders); `scripts/curriculum/{import-lib,import}.ts` (`npm run db:curriculum`) |
| Wiring | migrator image CMD `bootstrap && migrate && db:curriculum` with exactly six accepted files copied (`.dockerignore` exceptions); `createTestDb` imports by default; E2E runner imports after migrations; CI: `codex/phase3c*` trigger + import step run twice |
| Tests | `tests/unit/curriculum.test.ts`, `tests/integration/curriculum.test.ts`; meaningful upgrades of `database.test.ts` (11 migrations, 8 new tables), `migrations.test.ts` (journal 0009/0010 with 0007/0008 `when` now pinned literally; 0008→0010 upgrade with family data + import; atomicity after 0009/0010), `rls/isolation.test.ts` (the 8 curriculum tables named explicitly AND proven unwritable by `teka_app`) |

## Source identity and counts

- Revision `curriculum-2026-2027-6137ecf47a6c`; manifest SHA-256 `6137ecf47a6c37b59c146f61fd4b998484b607496fbf148a39ecd8986bea34e3` over the five accepted files (3 projected + `ANNUAL_PROGRESSION_2026_2027.md` and `SOURCES.md` as hashed provenance witnesses); pin manifest `accepted_phase1_baseline.json` SHA-256 `988a71e8…`; Git witness constant `afa3cdbe74d73d2611c92bf2096393f837170354` (pedagogy files byte-identical to it).
- Reproduced exactly: 123 PS targets / 173 GS targets / 150 GS bridges; 305 days, 213 eligible (22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2); 6 weekday legal holidays; 24 eligible dates in ordinary school breaks; the 2027-01-16 Saturday observance row; 426 slots (213 per level, none on an excluded date); 2 110 tags (PS focus 248 / review 413 / observe 248; GS focus 360 / review 335 + 154 bridge readiness checks / observe 352); 623 prerequisites = 582 edges + 41 `ENTRY:` texts; 18 shared rules; context guard = `context_limited` OR SR-COLL with its trace (Q1); 29 EVAR records with NULL printed pages (source convention).
- Lossless: both CSVs are rebuilt byte for byte (also by the runtime role from the database) and `competencies.json` semantically; the complete root (13 keys) is stored.
- Planning is not content: no lesson, package or publication table exists; canonical lesson count 0.

## Checks actually run (C tools container, real PostgreSQL 17.11)

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | pass (after fixing 7 type and 5 lint errors in the new code) |
| `npm run test:unit` | 14 files, 314 tests passed (36 new) |
| `npm run test:integration` run 1 | 1 failed / 420 passed (421): the 3B isolation test above |
| `npm run test:integration` run 2 (after correction) | 25 files, 421 / 421 passed, 160 s; redaction 3 420 values, 0 artifact hits |
| `npm run test:privacy-gate:integration` | ok in default and GitHub reporter modes |
| `python3 tools/pedagogy/pedagogy.py check --require-sources` | PASS (19/19, 57/57, 35/35, 3 pinned PDFs); tree unchanged |
| Canonical C `teka_dev` via the migrate service | attempt 1: 11 migrations applied, import FAILED (`ERR_MODULE_NOT_FOUND`: new files were mode 0600, unreadable by the image's `node` user; fixed with `chmod 644/755`, nothing else changed). Attempt 2: `imported` (projection `c610003504de…`). Attempt 3: `unchanged`. Read-only check: sealed, digest equal, 0 lesson tables, runtime has no write privilege |
| A + B stacks | read-only snapshot equal to `phase3c-baseline-ab-snapshot-00.json` in every field (env bytes/mode, containers, every table) |
| Preservation | 540/540 protected unchanged; auth/MFA/0000–0008 frozen; 9 old journal entries byte-exact |

## Contract corrections recorded (Root gate)

Applied to [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) and [`LEARNING_CONTRACT_REVIEW.md`](LEARNING_CONTRACT_REVIEW.md): Q1–Q10 decisions; R1 re-authorisation before any stored/semantic replay; R2 observation 14-day window on `observed_on`, no `observed_on ≥ target` rule; R3 DONE-only slot uniqueness, skip history, completion definition; R4 session revision pinning; R5/R6 implemented here; R7 staff test wording; R8 rendered fixture flows; R9 fixture provenance; R10 privacy QA.

## Correction fix-02 — C1-TEST-BUILD-OVERRIDE (Codex P2, local importer/test boundary)

> Task `phase3c-batch1-fix-02`; receipt `/private/tmp/teka-phase3c-audit/phase3c-batch1-fix-02-result.json`. (At that time not committed; since reviewed and included in commit `8108b1f7`.)

- **Finding:** `importCurriculum(url, { built })` and the exported `insertUnsealedRevision` accepted a caller-built projection on any local database, so a forged, internally consistent build could be sealed on a fresh canonical `teka_dev`/`teka_ci` under the real source hashes and witness. Runtime has no curriculum write; no remote exploit.
- **Correction (`scripts/curriculum/import-lib.ts` only):** a `built` override is refused (`LocalGuardError`, `assertDisposableDatabaseName` on the validated URL) **before any connection** unless the database is `teka_test_*`/`teka_e2e_*`, and re-checked against `current_database()` once connected; the insertion is private; the only exported hook, `testOnlyInsertUnsealedRevision`, checks `current_database()` with the same guard before any INSERT. The canonical import (pinned files, no override) is unchanged. No migration, schema, role, source field, hash, count or SQL invariant changed.
- **Regressions:** unit — overrides for `teka_dev` and `teka_ci` refused with `pg.Client.connect` never called; the plain canonical import and overrides for `teka_test_*`/`teka_e2e_*` reach `connect` (5 tests). Real PG — on the C stack's canonical database (`TEKA_DB_NAME`, `teka_ci` in CI) the test hook is refused inside a live transaction with 0 rows attempted (`pg_stat_xact_user_tables`) and the override is refused; every curriculum table's count + row digest is equal before/after (2 tests). Existing tamper, atomicity, seal-validator and concurrent-import tests unchanged (they run on disposable databases).
- **Checks:** typecheck pass; lint 1 genuine error in the new unit test (`no-misused-promises`) fixed, then pass; unit 14 files 319/319; real PG `curriculum.test.ts` + `migrations.test.ts` 48/48 (32 + 16). The 421-test full integration run above is the prior C1 regression, not re-run. Migrate image rebuilt (C only); canonical import `unchanged` (manifest `6137ecf47a6c`, projection `c610003504de`), exit 0. Source digest 311 files `41faa979…` (3 changed paths); 540 protected, frozen auth/MFA/0000–0008 and A/B stacks unchanged.

## Deviations and findings

- The contract review's draft `record_sha256` column was not created: jsonb has no byte form; the byte proof is the file SHA-256 plus the rebuild checks (R5).
- `source_printed_page`/`_end` are nullable: the 29 SRC-EVAR-2025 records carry `null` by the source's page convention (found by the strict validator on first run; 0009 regenerated before any commit or canonical apply).
- Q5 (`teka3c` cookie prefix) is deferred to the first batch that starts a C app (3C.4): it touches ~40 test assertions and no C app runs in 3C.1.
- Integration run 1 had one genuine failure (3B isolation test listing all tables); corrected as above, not weakened. Evidence kept privately.
- On a canonical import failure the migrate service exits non-zero, so the app (which depends on its success) never starts; migrations and the import are separate transactions by design (attempt 1 left the schema with no revision, then attempt 2 imported).
- Typecheck and lint were run once while integration run 2 was in progress (CPU load only; no shared artefact). Run 2 passed fully.
