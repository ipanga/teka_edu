# Phase 09-A: QA/QC (coordinator, Claude Code)

Self-checks by stream authors are not independent. The fresh-context reviews below are other Claude sessions that did
not write the code (not human reviews); they could not write files, so each `FINDINGS.md` was saved by the coordinator
from the reviewer's report. No agent listened to audio.

## 1. Final chain on the merged head (1c99e63; evidence `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/final/chain/`)

| Check | Result |
|---|---|
| tsc (project, rig tools) / eslint (src, tests, scripts, rig tools) | 0 / 0 |
| vitest unit | 1,859 passed (94 files) |
| builder vitest (8 files) | 78/78 |
| Integration, full | 984 passed, 28 skipped, 0 failed |
| OPS unit suites | web 37/70/22/19/40 (92 via `__main__`), recovery unit 64, preflight 11, R50 11, protection 9, restore 17, media-backup 122: OK; backup run_all + coverage: 1 FAIL (`34 != 33`, a stale pre-0032 count) → fixed in 1a058cc, rerun OK |
| R45 rehearsal (TEST key) | 38 PASS / 0 FAIL |
| Recovery lab with a pilot_programme row | 172/172; restored copy: 1 programme row, both family gates closed |
| Operator rig (merged-head images, down chain from rollback-0032) | run 171 PASS, operator 138 PASS; PASS_WITH_BLOCKERS (the two exact-V1 items NOT_EXECUTED, as in 07-D.1) |
| Upgrade rig to 0032 (merged-head images) | PASS, 75 steps, applied 9, readiness 9/9 |
| Preflight rehearsal r3 (simulated V1 traffic) | 9 pending; only the reviewed 0029 privilege change; 7 negative cases refused |
| audio-qa / audio-prep (Docker) / release-candidate | 114 OK (venv) / 208 OK, 15 skipped / 24 OK |
| check-site-09a (build 5370d5696942b7db) | Chromium 63/63, WebKit 63/63 |
| Pilot browser spec on the canonical rig | Chromium, WebKit, Firefox 162: pass |

Harness failures during the chain (node_modules symlink copied by the upgrade rig, Turbopack refusing an outside
symlink, numpy, a wrong `discover` invocation, a summary script printing the wrong rc) were analysed and rerun; causes
are recorded at the top of `chain2.sh`. None was a code defect.

**After the review #15 fixes (merged head 7930296)**: tsc 0, eslint 0 (src tests scripts), vitest unit 1,862/1,862 (95 files)
(`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/final/coord-7930296/`); the ops stream's run at 4301ee6
(same code tree): OPS suites all OK (preflight 13, programme 5, …), integration production-programme 1/1, operator rig
run 171 / operator 139 PASS incl. `b2_programme_via_production_migrator` (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/ops/r15/`).
Release candidate images must be rebuilt from the final head (the migrator image code changed).

**After the review #14 fixes (merged head 6b173b0)**, targeted reruns
(`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/final/coord-6b173b0/summary.txt`): preflight 12,
pilot-programme wrapper 5, R50 11, protection 9, coverage 9, recovery unit 64, audio-prep p09a 19, release-candidate 24:
all OK. Preflight r4 on the merged tree by the ops stream: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/ops/preflight-r4/run.txt`.

## 2. Fresh-context reviews

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/review-independent-<n>/FINDINGS.md`.

| # | Scope | Result | Outcome |
|---|---|---|---|
| 8 | 08.3 self-checked fixes (revision 6 `ac488f4..3a02f70`; release `0cf888d..661b37c`) + the held-key defect | **BLOCKER-1** unplayed decisions counted as acceptance (reproduced); **MAJOR-2** 3 adoptions without playback; 2 MINOR, 3 NOTE. No regression in the 08.3 fixes | Fixed by the audio stream (playback gate everywhere, r6) |
| 9 | Audio stream (manifest, gate, site, re-registration) | Counts reproduced independently (27/373/22/351); **MAJOR-1** import trusted imported coverage; **MAJOR-2** listening not bound to decision time; 5 MINOR | Fixed (cb66084) |
| 10 | Ops stream | **M1** preflight blind to weakening changes; **M2** compare unusable under live traffic; **M3** R50 could not reach COMPLETE; 7 MINOR | Fixed (c75c8f0, ee7828b) |
| 11 | App stream (0032, pilot clock) | 0 BLOCKER/MAJOR; 5 MINOR (empty window, USAGE error, starts_on, operator SQL, future window) | Fixed (ff9866f) |
| 12 | Audio fixes cb66084 | MAJOR-1/2 closed; 3 new MINOR (two tabs, schema downgrade, import replacement) | Fixed (1043d00) |
| 13 | App fixes ff9866f | All closed; 1 MINOR (closed state served history media) | Fixed (3f3b168) |
| 14 | Merged head 1c99e63 (ops/audio/app fix commits) | **N1 MAJOR** the pilot programme row was a production write outside any procedure step; 5 MINOR (settings/overloads, scan coverage, write steps under read-only authorizations, playback type strictness, stale counts) | Fixed (21a65d5 audio; 1a058cc, 3b1d54d ops) |
| 15 | Review #14 fixes (programme wrapper and steps, preflight) | Wrapper safe in a live scratch run; **MAJOR-1** the programme step could not run as written (DB-host socket vs pg_hba / migrator secret on W); 2 MINOR | Fixed (4301ee6: programme record/remove through the production migrator path; AUTH-RO-6) |
| 16 | Fix 4301ee6 | 0 BLOCKER/MAJOR; all review-#15 items CLOSED (8 switches, FOR SHARE lock, identity, dry run write-free reproduced); MINOR-A + NOTE-B fixed by the coordinator (doc); NOTE-C/D/E open (minor) | see §2a |

### 2a. Review #15

Review #16 closed review #15. Its MINOR-A (9a verification covered 3 of 7 grants, REVOKE not listed) and NOTE-B (AUTH-RO-6 missing from the preamble) are documentation fixes made by the coordinator in the final commit and are **not re-reviewed**. Open notes: the programme read-back compares dates only (NOTE-C), psql echo (NOTE-D), the 8-switch and lock cases are not yet in the repository integration test (NOTE-E; reproduced by the reviewer only).

## 3. Verdict per order section

| § | Requirement | Status |
|---|---|---|
| 1 | Earliest safe controlled release; no February | Candidate ready locally; February not started |
| 2 | Pilot 09-01…09-11, staged 1/3/5, date-independent access, data preserved | Done locally (0032 + clock; integration tests incl. history/progress survival); activation not done (owner) |
| 3 | Full pilot listening mode, exact total | Done: 351 files on `pilote.html`; gate, attribution, persistence, shortcuts, continuous play, estimate tested in two engines; sampling stays a proposal |
| 4 | Two re-registrations, 7 refused, edition 3, review page | Done: @3/@4(/@5) byte-identical; 5 of 7 resolved by played accepts, 2 unheard candidates on comparaison.html; COMPARE-1-INTRO choice open |
| 5 | Missing authentic sounds | None in the pilot window |
| 6 | Pilot versions in Chromium / WebKit / Firefox; device checklist | Done on the local rig; real devices not done (human) |
| 7 | Production readiness | Verified locally / prepared; production steps need owner authorizations; R50 not before 2026-12-12T15:40Z |
| 8 | Independent review of 08.3 fixes and new release-critical changes | Reviews #8–#15; findings fixed |
| 9 | French report, checkpoint | Report delivered; tag and bundle below |

## 4. Incidents

- The app stream's first integration run removed the heavy lock while the ops stream held it (recreated within
  seconds, noted); later one overlap between the app chain and review #12. Both runs passed; no result affected.
  Wrappers now remove only their own lock.
- The owner listening session of 2026-12-10 recorded 1,861 accepts without playback (TD-62); handled as
  `unplayed_decision`, never counted.

## 5. Not verified

Human listening, educator, rights, supervised children, real devices, production (any read or write), live Grafana /
Loki labels, the real restore drill, the exact pinned tools image (substitute used), drizzle snapshot regeneration.
