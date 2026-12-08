# Phase 07-B.1 QA stream (TD-15, 318 playback, skipped tests, TD-14)

Local only, fictional accounts, disposable clones of the owner preview DB (read by pg_dump only). Evidence:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/qa/`. Self-review only, not independent.

## Tools (`docs/v2-phase07b1/qa/tools/`)
build.sh (standalone build per SHA) · instance.sh (clone/start/stop/reset-limits/drop, DBs `teka_test_p07b1_qa*`, ports
4601/4641) · run-318.sh + play-day.cjs + ledger.py (318 playback, any engine, re-runnable on any build path) ·
run-e2e.sh (TD-15 suite) · run-native-firefox.sh · run-integration.sh · run-lab-purpose.sh (disposable `teka_s3_lab`
cluster) · run-perf.sh + perf-family.mjs + pg-count-proxy.mjs (TD-14).

## Coverage matrix (tests/e2e-pilot/family-regression.spec.ts, parameterised by TEKA_QA_DAY)
| Requirement | Test (line) |
|---|---|
| ordinary sign-in | :181 |
| registration (Mailpit read-only) | :196 (createFamily) |
| V1 -> V2 routing, no loop | :200 |
| V2 off: V1 unchanged | :222 (v1-mode instance, same DB) |
| corrected lesson (MS 2027-01-07 / 01-20 v2) | :240 (skips with reason on other days) |
| interrupted lesson / resume | :256 |
| Amani PS, Bisi MS, Kito GS play | :292 |
| simulated date: garden, calendar, progress, library | :307 |
| counts + month navigation | :328 |
| cross-household isolation | :356 |
| caregiver via real invitation; owner-only refusals (403) | :379 |
| class change keeps history [ENROLLMENT-STREAM] | :478 (history-visible assertion only with TEKA_QA_EXPECT_CLASS_HISTORY=1; observed at 07dcf15: earlier MS run shows as none after MS->GS->MS) |

## 318 playback
Baseline 07dcf15 Chromium: 318 run, 313 passed, 5 failed (guided « J'ai fini » not stable: 2026-10-29 MS, 2026-11-11 MS,
2026-11-13 GS, 2026-12-24 MS, 2027-01-28 MS), 927 activities. Cause: 2 px hover flicker of `.btn` (D2 class).
Fix 4481829 (hit strip + no lift under reduced motion) + CSS invariants. Rerun on af4b451: see `318-chromium-af4b451/`.

## Skipped integration tests (28 of 948 at 5883d48)
- 21 `production-purpose.test.ts`: lab-only guard (TEKA_PRODUCTION_PURPOSE_LAB=1 + cluster `teka_s3_lab`). Run on a
  dedicated disposable local cluster via run-lab-purpose.sh: 21/21 passed, cluster deleted. Related always-on coverage:
  `tests/integration/editorial-canonical.test.ts:133-325` (seal, rename/copy closure, dry run, canonical_local).
- 7 `v2-media-history.test.ts`: needs TEKA_P07A_STORE (store with manifests v5 then v1). Run with a local store
  built from the November roots: 7/7 passed.
- Skipped never counted as passed; both groups now ran.

## TD-14 (day 2026-10-14, one fictional household, statements per page through the counting proxy)
07dcf15, V2 on: /app/pilote 26 (gate 8), child 23 (4), calendrier 41 (12), progression 41 (12), bibliotheque 35 (8),
/app/enfants 30 (12), /app/compte 18 (4), /app 30 (12). V2 off: 14-43, gate 0. Fixture clock issues no query; a V1
household in release mode adds 2 clock statements per entry call (analytical: release mode cannot run on a fixture DB
without weakening gates). Memo acc35c4 reads gate + entry once per transaction (unit tests: 4 statements first call,
0 after). Memo-build numbers and clean latency reruns: `perf-af4b451/`, `perf-07dcf15-rerun/`.
Note: the first `perf-07dcf15/` latency overlapped the integration suite run; use the rerun for latency.
