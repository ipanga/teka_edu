# Teka V2 Phase 05-C: readiness

Updated 2026-12-06 (closure of B1–B4) by Claude Code, primary development and QA/QC agent since the owner's
2026-12-06 directive. Branch `codex/v2-phase05c`, worktree `/Users/Apple/.codex/worktrees/teka-phase05c/teka_edu`, from
Phase 05-B `30ce3b3`. Validated closure candidate: **`eeabb6d`** (history: `0790fb8` recovery candidate, `c7d1a6f`
first verdict, `77c590c` B1/B3, `c9c543c` ownership docs + B4 instrumentation, `eeabb6d` review fixes + B2 rig); the
documentation/evidence checkpoint on top of it changes no code (see `git log`). Not pushed.
**V2 stays disabled in production. Nothing here authorizes deployment, migration, activation or any live change.**

## 1. Verdict

**Technical verdict (Claude Code): PASS WITH BLOCKERS — technical blockers B1–B4 RESOLVED; remaining blockers are
human, rights, monitoring and owner gates only (G4, G5, G6, G9).** Every engineering item the owner listed for closure
is fixed and re-verified on local, disposable infrastructure with fictional data. Phase 06 production stages remain on
**HOLD** until G4/G5 have signed records, the owner accepts the G6 monitoring coverage, and the owner authorizes each
production action separately (`docs/DEVELOPMENT_WORKFLOW.md` §0.5). `PHASE-06-PROPOSAL.md` stays a proposal.

**What each review actually verified.**
- *Deterministic tests* (receipts in §2): the evidence the verdict rests on.
- *Fresh-context reviewer session* (separate Claude session, code only, no tests run): read `teka-dbops.sh`, the lock
  and `v2-disable` changes in `teka-release.sh`, and the capacity attribution. It reported 3 important and 4 minor
  findings plus a nit. **All were fixed and each has a test** (§4): approval-mode check skipped on a bad mode;
  concurrent stale-lock recovery and lock release by a former owner; Docker `HOME`/context inheritance; web vs
  database lock interplay; media-root parity; container identity before recreate; non-causal attribution window;
  literal `--confirm=`. The reviewer did not re-review the fixes; the fixes are verified by tests only.
- *Self-review* (Claude Code, this session): design and documentation; not independent.
- No Codex verification exists for the closure work.

## 2. Results (local, disposable, fictional data; none is production)

| Area | Result on `eeabb6d` unless stated | Evidence |
| --- | --- | --- |
| Typecheck, lint | Clean | `evidence/closing/typecheck.txt`, `lint.txt` |
| Unit tests | **1494 passed** (60 files) | `evidence/closing/unit.txt` |
| PostgreSQL integration | **902 passed, 21 guarded skips, 0 failed**, one consolidated run including the real-Mailpit mailbox test (lab Mailpit checked healthy first) | `evidence/closing/postgres-consolidated.txt` |
| Guarded production-purpose suite | **21/21** in a throwaway cluster | `evidence/closing/postgres-purpose.txt` |
| Python release tooling | **161 passed** (incl. new launcher contract tests: helpers byte-identical to the release tool, image only from evidence, pinned compose, confined input) | `evidence/closing/python-tooling.txt` |
| Release selftest, capacity selftest | OK, passed | `evidence/closing/release-selftest.txt` |
| Fake-Docker release scenarios | **657/657** (disposable offline Debian container), incl. B1, B2, B3 and review-fix scenarios; a mutation check (immutable-image, retag and live-lock guards weakened) fails 8 named checks | `evidence/fake-docker-scenarios.txt` |
| B1 launcher on real Docker | **16/16** positive and negative cases against the real production-migrator image (real image inspect, real compose render) | `evidence/closing/dbops-real-docker.txt` |
| Signed operator + B2, exact-V1 rig | Smoke **30 PASS** + 1 NOT_EXECUTED (V2 replay through V1, by design); operator stage **40 PASS** (8 negative guards, full signed sequence, 11 B2 stages) + 1 NOT_EXECUTED (exact V1 migrator image not archived); 0 failed | `evidence/operator-exact/`, `ROLLBACK-REHEARSAL.md` § Operational rollback |
| Sustained load (0.75 CPU / 512 MiB), 20 min per size | 5 and 10 children, 21.4 min each: gate met, **0 real failures**, 0 OOM, 0 HTTP errors, p95 write 148/196 ms, peak 195/210 MiB; all 148/272 media aborts attributed to the player's own source change (lag ≤ 17 ms), 0 media element errors; counter fix validated | `CAPACITY-DECISION.md` §5.5, `evidence/sustained/` |
| Candidate web image | `sha256:59b077cf…258e9`, linux/amd64, user `node`, built from `0790fb8`; **reused**: no build input (Dockerfile, `src`, `content`, packages, migrator tooling) changed since | `evidence/candidate-web-image.txt` |
| Exact V1 rollback image | Release `17d3b785`, `sha256:f3000c6b…09ec7d` (unchanged evidence) | `evidence/rollback-image.json` |
| Encrypted DB + media recovery | Unchanged since `0790fb8` (fixture RTO 10351 ms, RPO 874 ms; not production) | `evidence/recovery/summary.json` |
| Browser / content | Reused: application and content unchanged since `30ce3b3`; owner review page 18/18, 1255 media, served at `http://127.0.0.1:4391/phase05c/consolidated-review.html` | `evidence/browser-gallery.json` |

## 3. Gates

| # | Gate | Status |
| --- | --- | --- |
| G1 | Consolidated regression on the final candidate | **MET** (`eeabb6d`) |
| G2 | Production-shaped rehearsal on the exact V1 image | **MET locally**, including the operational rollback (B2); two NOT_EXECUTED stages by design (§2) |
| G3 | Security, migration, isolation, media-integrity, release-tool checks | **MET** (B1, B3 resolved; review findings fixed) |
| G4 | Rights clearance (voice, model, datasets, illustrations, Oka art) | **OPEN** (owner/legal) |
| G5 | Educator review, French listening, supervised PS/MS/GS child tests, device and accessibility tests | **OPEN** (qualified humans) |
| G6 | Monitoring history | **PARTIAL**: ≈7.75 days of Grafana history, not 14 (nothing fabricated, monitoring unchanged); Better Stack history not accessible; SportRDC OOM cause unattributed, caps unchanged |
| G7 | Sustained multi-household load with writes | **MET** (full 20 min per size; B4 resolved) |
| G8 | Clean Git checkpoint | **MET** locally; not pushed |
| G9 | Pilot households (≤ 5), calendar decisions, Phase 06 authorization | **OPEN** (owner) |

## 4. Blockers: resolution record

- **B1 RESOLVED.** `deploy/ovh/web/teka-dbops.sh` is the only launcher of both migrator compose files. Image = the
  verified `MIGRATOR_IMAGE_ID` of `releases/approved/<sha>.env` (immutable ID; tag must still resolve to it; arch/os/
  user/revision/title checked; approval kind checked); compose files, cluster identifier and approver key pinned in the
  root-owned target conf; inputs confined to `operator-input/<name>` with no symlink, special file, foreign owner or
  writable entry; media root validated as the web overlay does; clean environment, root `HOME`, default context; own
  lock; audited. Manual `TEKA_MIGRATOR_IMAGE=… docker compose` forms retired in `RUNBOOK.md`, `PRODUCTION_PURPOSE.md`,
  the compose headers and `PRODUCTION-RUNBOOK.md` §3.
- **B2 RESOLVED.** Strategy and rehearsal in `ROLLBACK-REHEARSAL.md` § Operational rollback: web rolls back to V1, the
  database stays at 0026, tooling keeps the newer schema-compatible migrator; verify, encrypted backup + verification,
  no-op migrate, unchanged journal and forward redeploy all passed on the exact-V1 rig.
- **B3 RESOLVED.** `v2-disable` is idempotent and fail-closed with recovery of provably stale residue (table in
  `PRODUCTION-RUNBOOK.md` §4); a live holder, drift, an unknown container or missing state with V2 settings are
  refused with the database-switch fallback named. Both paths are documented and tested.
- **B4 RESOLVED.** Cause confirmed with per-event attribution (player source replacement), not by redefining failures;
  genuine failures (unattributed aborts, element errors, HTTP errors, failed writes) still fail the gate.
- **Post-closure review fixes (2026-12-06, after `eeabb6d`; verdict unchanged).** A second fresh-context reviewer
  session (code reading only) reported findings on the release tooling; the confirmed ones were fixed in
  `teka-release.sh` / `teka-dbops.sh`: stale-lock recovery now moves aside only the exact lock instance it judged
  (single observation of directory identity + owner bytes, age from that observation, `flock`-serialised, identity
  re-checked after the move, put-back with `mv -n -T` that never nests or clobbers); `teka-dbops.sh` takes
  `.dbops-lock` before checking `.lock`; captures that can refuse inside `$(...)` end the capture (a malformed or
  duplicated `V2_COMMON_MANIFEST_SHA256` is refused by the operator launcher instead of read as unset); the
  `v2-disable` container-owner check runs before the dry-run exit; duplicate `local mode` removed. New tests:
  fake-Docker **723/723** (was 657; 66 new assertions in 8 "review" scenarios), Python **165** (was 161). With the
  pre-fix scripts the new scenarios fail 26 assertions; with the PID guard in `release_lock` removed, the 2 new
  replaced-owner assertions fail. Deterministic tests only; the fixes were not re-reviewed by a separate session.
  Details: `QA-QC.md` §7, `PRODUCTION-RUNBOOK.md` §1.3, §3, §4.
- **Second post-closure review fixes (2026-12-06, after `4476507`; verdict unchanged).** An independent reviewer of
  `4476507` (code reading) reported lock findings 1–5 and 7; each was confirmed by a failing behaviour test and fixed in
  both tools: locks are published only complete (owner record written in a private `.lock.new.<pid>` /
  `.dbops-lock.new.<pid>`, then `mv -n -T`, held only if the temp is gone and the owner record is ours), so a paused
  holder can no longer have a live ownerless lock "recovered"; an owner-record write failure leaves no lock and is
  reported distinctly; the `v2-disable` dry run applies the real run's lock judgement; a lock released while being
  examined is taken instead of refused; a verified move aside is audited at once and named if another operation then
  wins the lock; a moved non-directory is put back with a correct message. Stale temps block nothing and are reported
  by `status`. Fake-Docker **815/815** (was 723; 92 new assertions in 6 "review2" scenarios), Python **168 OK** (was
  165). With the `4476507` scripts the new tests fail 42 fake-Docker assertions and 5 Python contracts. Deterministic
  tests only; not re-reviewed by a separate session. Details: `QA-QC.md` §7, `PRODUCTION-RUNBOOK.md` §1.3, §3, §4.
- **Remaining (not engineering):** G4, G5, G6 residual, G9. Owner decisions still open: calendar vacation eligibility
  and time zone, V1 March/April packages vs P7, content-phase authorization for October–December.

## 5. Not claimed

No educator, rights, listening, device or child-test result. No production measurement, no production RTO/RPO, no
amd64 load figure. The local review data is fictional and is not an approval.
