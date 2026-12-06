# Teka V2 Phase 05-C: QA/QC

Updated 2026-12-06 (closure) by Claude Code. **Verdict: PASS WITH BLOCKERS; technical blockers B1–B4 resolved** on
`eeabb6d`; remaining blockers are the human, rights, monitoring and owner gates (`READINESS.md` §1, §3, §4). Owner
acceptance and qualified human reviews are separate and open. §2–§3 below record the first verdict on `0790fb8`; §7
records the closure.

## 1. Rules applied

- Reuse earlier evidence only where re-checked against its archived receipt; one consolidated run on the candidate;
  only invalidated checks rerun.
- Disposable local infrastructure, fictional data, rehearsal credentials. No production access, no production secrets.
- Self-review is not called independent. One fresh-context reviewer session read the production-relevant diff
  (`Dockerfile`, both V2 compose files, `teka-release.sh`, `production-db.ts`, `run.ts`, `release-lib.ts`, migrator
  lock files); it ran no tests. Its findings are B1–B3 in `READINESS.md` §4, each re-confirmed by reading the code.

## 2. Candidate

| Item | Value |
| --- | --- |
| Baseline | `30ce3b3` (Phase 05-B) |
| Branch / worktree | `codex/v2-phase05c` · `/Users/Apple/.codex/worktrees/teka-phase05c/teka_edu` |
| Validated commit | `0790fb8` (application sources `src/app`, `src/components/v2`, `content/v2` identical to `30ce3b3`) |
| Later commits | documentation, evidence and the capacity-harness counter fix (`scripts/v2/phase05c-capacity.mjs`, lint-clean, harness self-test passed); no product code |
| Candidate web image | `sha256:59b077cf…258e9` linux/amd64 (local only) |
| Exact V1 image | `sha256:f3000c6b…09ec7d`, release `17d3b785…`, archive `sha256:d297b05f…e2143` |

## 3. Results

See `READINESS.md` §2 for the full table and evidence paths. Totals on `0790fb8`: typecheck and lint clean; **1494**
unit; **902** PostgreSQL integration passed + 21 guarded skips, which are covered by the separate **21/21** guarded
suite; **154** Python release-tooling; release selftest OK; 513 fake-Docker assertions; operator rig **28/28**; exact
V1 smoke 29 PASS + 1 NOT_EXECUTED by design; browser review **18/18**.

The single consolidated failure (`mail-outbox.test.ts`, real Mailpit) was environmental: the local Mailpit container
(`teka-v2-phase04-mailpit-qa`, SMTP 127.0.0.1:11252) was stopped with Docker. After starting it through the existing
lab launcher, the file passed 37/37 on the same commit. `evidence/STATUS.json` keeps the consolidated job as `failed
(exit 1)`; the rerun receipt is `evidence/closing/postgres-mail-rerun.txt`.

## 4. Recovery record (Codex session interrupted 2026-12-06)

- **Checkpoint failure** `cp: docs/v2-phase05c/evidence/sustained/smoke.json: No such file or directory` (exit 1,
  11:59). Running the same `mkdir -p` and `cp` directly at 14:11 succeeded, so the error did not reproduce outside that
  headless session; its exact cause is **unconfirmed**. Structural defects that made it fatal were fixed: the script ran
  while the sustained job was still writing (0-byte result), hard-coded one smoke path, appended to `QA-QC.md` on each
  run, and aborted the whole checkpoint on any missing item. Replacement:
  `scripts/v2/phase05c-rehearsal/checkpoint.sh` + `archive-evidence.py` (idempotent; every source optional; ledger
  `evidence/STATUS.json` with `archived / missing / incomplete / pending / completed / failed`; nothing fabricated).
- **Background jobs found:** none alive. Capacity attempt 1 exited 2 (`out_dir_not_empty`); attempt 2 completed at 12:09
  with exit 1 (`completed_with_findings`). The queued closing validation and image build had exited 2 early ("load test
  still running") and never ran; they were rerun once (§3).
- **Capacity reporting defect:** `progressWrites` lost concurrent increments; fixed after the run (`CAPACITY-DECISION.md`
  §5.1.1). Measured load is unaffected.

## 5. Resuming after an interruption

1. `cat /private/tmp/teka-v2-phase05c-active` (scratch; cleared at reboot). Durable copies of the irreplaceable
   artifacts (exact V1 archive, review page and media, Phase 05-B gallery, proofs, capacity JSON, operator summaries;
   no secrets) are in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase05c-2026-12-06/` with `SHA256SUMS`.
2. Check exit receipts (`*-exit.txt`) before starting anything; never start a duplicate.
3. `bash scripts/v2/phase05c-rehearsal/checkpoint.sh "<message>"` archives and commits honestly at any time.
4. Review page after a reboot: restore the gallery from the durable copy and serve it on the **same origin**
   (`python3 -I -m http.server 4391 --bind 127.0.0.1 --directory <gallery>`, with `phase05c` linked to the review
   folder) so the browser-stored review decisions remain visible.

## 6. Human gates (not QA-closable)

Rights clearance, educator and French listening review, supervised child tests, device tests: `READINESS.md` G4, G5.

## 7. Closure of B1–B4 (2026-12-06, candidate `eeabb6d`)

| Check | Result | How it was verified |
| --- | --- | --- |
| Consolidated regression | types/lint clean; unit 1494; PostgreSQL 902 + 21 guarded skips, 0 failed (mailbox test inside the run, Mailpit healthy first); guarded 21/21; Python 161; release and capacity selftests OK | deterministic, one detached run with exit receipt `closing-validation-exit.txt` = 0, clean tree |
| Release tooling (B1, B3, review fixes) | fake-Docker 657/657; mutation check fails 8 named assertions when guards are weakened; real-Docker launcher 16/16 | deterministic |
| Signed operator + operational rollback (B2) | exact-V1 rig: smoke 30 PASS, operator 40 PASS (11 B2), 2 NOT_EXECUTED by design, 0 failed | deterministic, receipt `b2-operator-exit.txt` = 0 |
| Capacity (B4) | 20 min × {5, 10} children, gate met, 0 real failures, all media aborts attributed (lag ≤ 17 ms) | deterministic, receipt `b4-capacity-exit.txt` = 0; three earlier launch attempts refused before running (work directory not empty ×2, label rule) and are kept as failed receipts |
| Fresh-context review | 3 important + 4 minor findings + 1 nit on the new tooling and harness; all fixed with tests | separate reviewer session, code reading only; fixes verified by tests, not re-reviewed |
| Reused, not rerun | candidate web image (no build input changed since `0790fb8`), browser and content evidence (application and content unchanged since `30ce3b3`), recovery rehearsal (backup tooling unchanged) | `git diff` of the build inputs |

Self-review covered the design and the documents only and is not presented as independent.

**Post-closure review fixes (2026-12-06, after `eeabb6d`; no verdict change).** A second fresh-context reviewer
session (code reading only, no tests run) reported findings 1–12 on the release tooling; findings 5–8 were out of
scope for this fix. Confirmed and fixed, each with a behaviour test:

| Finding | Fix | Test (fake-Docker scenario) | Shown to fail without the fix |
| --- | --- | --- | --- |
| 1 recovery re-read the owner record after judging it; age not re-applied to what is moved | single observation (identity + owner bytes + identity), liveness/age from it, `flock` serialisation, identity + bytes re-checked after the move | `review 1: recovery judges ONE observation…`, `…age check applies to the instance that is moved…`, `…one lock recovery at a time` | yes (pre-fix scripts, file-system pause shim) |
| 2 dbops checked `.lock` before creating `.dbops-lock` | acquire `.dbops-lock`, then check `.lock` (EXIT trap releases) | `review 2: dbops takes its own lock before checking the web lock…` (+ rollback not blocked) | yes |
| 3 `$(...)` captures lost `die` (errexit off) | `\|\| exit 1` on the `approval_mode` capture (both tools) and the `V2_MEDIA_ROOT` / `V2_COMMON_MANIFEST_SHA256` captures in `teka-dbops.sh` `media_root_ok` | `review 3: a malformed or duplicated V2_COMMON_MANIFEST_SHA256…` | yes for `teka-dbops.sh`; the release-tool assertions pass before and after (its read is top-level, already strict) |
| 4 "lock not removed" tests passed without the PID guard | new test replaces the owner record mid-run (release and dbops) | `review 4: a run whose lock record was replaced never removes it on exit…` | yes (PID guard removed: 2 assertions fail) |
| 9 dry run skipped the container-owner check | check moved before the dry-run exit | `review 9: a v2-disable dry run refuses what the real run refuses…` | yes |
| 10 put-back could nest inside a new `.lock` | `mv -n -T` put-back; if it cannot, the lock stays aside, named and audited | `review 10: a replaced lock is put back without nesting…` | yes |
| 12 duplicate `local mode` | removed | static (`test_v2_tooling.py`) | static only |

Counts: fake-Docker 657 → **723/723**; Python 161 → **165 OK** (new static contracts: acquire-then-check order,
strict captures, single-observation/no-clobber recovery; `approval_mode` added to the byte-identical helper list).
Pre-fix scripts + new tests: 697 passed, 26 failed (all in the new scenarios). Logs:
`/private/tmp/teka-v2-phase05c.P30Na8/postreview-*.log`. Deterministic tests only; the fixes were not re-reviewed by a
separate session.

**Second post-closure review fixes (2026-12-06, after `4476507`; no verdict change).** An independent reviewer of
commit `4476507` (code reading only) reported findings 1–5 and 7 on the lock handling (finding 6 was not part of this
work order). Each was first reproduced by a new behaviour test against the `4476507` scripts, then fixed:

| Finding | Confirmed | Fix | Test (fake-Docker scenario) | Fails on `4476507` |
| --- | --- | --- | --- | --- |
| 1 `mkdir .lock` then owner write: a holder paused > 60 s between them could have its live, ownerless lock recovered; on resume it wrote its owner into the recoverer's lock and both ran | yes | shared `lock_publish` (byte-identical in both tools): owner record in a private `<lock>.new.<pid>`, `mv -n -T` onto the lock name, held only if the temp is gone and the owner bytes are ours; loss removes the temp; `status` reports temps (live/gone); recovery does not delete them (they block nothing) | `review2 1: only complete locks are published…` (release + dbops; holder paused in `proc_start` via the `cut` pause shim) | yes (9 assertions, incl. "resumed holder is refused", "owner record untouched") |
| 2 `v2-disable --dry-run` exited 0 where the real run refuses on the lock | yes | the dry run calls the same judgement (`lock_recover_stale … 1`): live, unknown without flag, ownerless < 60 s, flock/GNU stat missing, recovery running, non-directory → refused; read-only flock probe, nothing created | `review2 2: a v2-disable dry run judges the lock exactly like the real run` | yes (11 assertions) |
| 3 holder releases between the failed `take_lock` and the identity read → "lock disappeared … rerun" | yes | under the recovery flock, an absent `.lock` is taken once (`take_lock`) before refusing | `review2 3: a holder that releases while v2-disable examines the lock…` (`flock` pause shim) | yes (2 assertions) |
| 4 verified move aside, then another run takes `.lock`: "nothing changed", no audit | yes | `stale lock moved aside …` audited right after verification; refusal names `.lock.stale-*`, says V2 not closed; `lock recovery incomplete` audited | `review2 4: a verified move aside is audited and named…` | yes (3 assertions) |
| 5 a failed owner write left the process's own ownerless lock | yes | fixed by 1: the temp is removed, `take_lock` returns 2, refusal "cannot write the lock owner record", no lock left (release and dbops) | `review2 5: a failed owner-record write leaves no lock…` (zero file-size limit, SIGXFSZ ignored) | yes (7 assertions) |
| 7 post-move check said "nothing changed" when the moved item was not a directory | yes | a non-directory `.lock` is refused before any move; a non-directory found after the move is put back and the message says so | `review2 7: a moved item that is not the judged lock directory is put back…` | yes (6 assertions) |

The existing `review 2` scenario now pauses `teka-dbops.sh` just before it publishes its lock (the old `mkdir
.dbops-lock` step no longer exists); its 4 assertions fail on `4476507` only because that pause point is absent there.
New static contracts (`test_v2_tooling.py` `LockPublicationContract`; `lock_owner_bytes` and `lock_publish` added to
the byte-identical helper list): 5 fail or error on `4476507`.

Counts: fake-Docker 723 → **815/815**; Python 165 → **168 OK**. `4476507` scripts + new tests: fake-Docker 773 passed,
42 failed (all in the new or re-pointed scenarios); Python 4 failed + 1 error. Logs:
`/private/tmp/teka-v2-phase05c.P30Na8/postreview2-fake-release.log`, `postreview2-python.log`, exit codes
`postreview2-exit.txt`. Emergency paths: `rollback` and `v2-disable` still never consult `.dbops-lock` (tested).
Deterministic tests only; the fixes were not re-reviewed by a separate session.

### 2026-12-06 — fresh-context review of 162138a (lock publication and recovery)

Independent fresh-context reviewer (Claude Code subagent, read-only), reran `python3 -I -m unittest` (168 OK) and the
offline fake-Docker suite (815 passed). **No correctness defect in the lock protocol.** Residual items, all fail
closed (V2 never left wrongly open, no two operations run together), recorded and not fixed:

| # | Severity | Item | Effect |
| --- | --- | --- | --- |
| 1 | minor | `audit()` write failure (disk full, file-size limit) inside `lock_recover_stale` exits under `set -e` right after the move-aside, before the message naming `.lock.stale-*` | `.lock` absent, V2 still open; rerun takes the lock. Fix: non-fatal audit in recovery + test |
| 2 | minor | Non-directory `.lock` refusal says "inspect it (status)", but `status` only reports a directory | Operator sees no warning in `status`. Fix: report any `.lock` entry |
| 3 | nit | Transient read-back failure after a successful publish leaves an own, ownerless-looking lock | Needs a v2-disable recovery; very unlikely |
| 4 | nit | `.lock-recovery` being a directory: dry run says it would recover, real run fails with a bash redirection error | Both fail closed |
| 5 | nit | `status` may label a crash temp "running" after PID reuse | Advisory only |

Verdict unchanged (PASS WITH BLOCKERS; G4/G5/G6/G9 open). These are candidates for the next release-tool touch,
before stage 1 of the Phase 06 package.
