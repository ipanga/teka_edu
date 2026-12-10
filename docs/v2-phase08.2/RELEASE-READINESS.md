# Phase 08.2 release readiness (DRAFT, readiness stream, 2026-12-10)

Branch `claude/v2-p082-readiness`, from `v2-phase08.1-candidate` (`ddd2baf`). Local work only: nothing was pushed,
deployed, migrated in production, published or activated. No production signing key was used. No monitoring
setting was changed, and FootRDC and SportRDC were not touched. Every check below is a self-check by the author. It
is **not** an independent review; a fresh-context review is still to come.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness` (written `EV` below).

**Readiness answer: still NO-GO.** R45 now has a local implementation. Human, rights, operational, time-bound and
production gates stay open, and a new blocker was found (R61).

## Commits

| Commit | Content |
|---|---|
| `cf5757b` | R45: signed `subsequent-ovh-production` release scope bound to the replaced release (local, not installed) |
| `4ecfd8e` | MH-2 test: package-builder `install` is append-only |
| `187ad18` | Sep–Jan reconciliation scaffold (`scripts/v2/release-candidate/`) |
| (this commit) | This document; RELEASE-GATES R45 and R61 |

## 1. R45: signed, upgradeable release mode

The design follows RELEASE-MODE-PROPOSAL.md §4a.
- The signed record carries `release_scope`.
  - `first-ovh-production` forbids `replaces`.
  - `subsequent-ovh-production` requires `replaces` = {`release_sha`, `web_image_id`, `ahead_by`}.
  - The statement must name both commits.
  - The replaced image must not be one of the new bundle's digests.
  - Validity is 24 h maximum, and each record is single-use (the `consumed/` markers are unchanged).
- The writer has no default scope (`--release-scope` is required). It proves strict descent through the GitHub
  compare API (`ahead`, `behind_by` 0).
- On the WEB host, `scope_gate` runs after signature verification, under `releases/.lock`, at load and again at
  deploy. It compares the scope with `releases/current` (RELEASE, IMAGE, MODE=teka).
  - A first-scope record is refused once a release exists.
  - A subsequent record is refused if it is stale or replayed against another current release.
- Rollback is unchanged: not gated by any approval, one level only.
- The 5-household cap (DB trigger, RLS, operator) is untouched. None of the files changed touches it.

| Check | Result | Receipt |
|---|---|---|
| Python release tests (`test_teka_release`, incl. 8 new subsequent-scope tests) | 90 OK (baseline 82) | `EV/r45/py-cf5757b/` |
| Shell scenarios (fake docker) | 891 passed / 0 failed (baseline 815) | `EV/r45/sh-cf5757b/` |
| End-to-end rehearsal (real `teka-release.sh`, `teka_release.py`, `ssh-keygen`; fake docker and GitHub) | 38 PASS / 0 FAIL | `EV/r45/rehearsal-cf5757b/receipts.txt`, `summary.json` |

The rehearsal path is: first release → refusal of a second first-scope record → subsequent signed release → stale
and tampered records refused → rollback preflight (dry run) and rollback → replays refused → expired record refused
→ a fresh record for an already-loaded commit → one-level rollback limit.

Kept as evidence: one earlier rehearsal run failed because of an error in the test's own tamper pattern. It is in
`EV/r45/rehearsal-dev1-FAILED-own-tamper-pattern`.

What was not verified, and what remains open:
- the real WEB host and the real GitHub compare API (both are faked);
- installation on the host.

The installation, the P1 amendment and any key use stay owner-authorized steps. The proposal's §4b
`expected_final_tag` binding is **not implemented**.

## 2. Drift review since 07-D.1 (`79bbfdf`)

No changes since 07-D.1 in:
- migrations, including `rollback-0031.sql`;
- rollback-preflight;
- `release-lib`;
- `scripts/db`;
- `deploy/ovh/web` (before R45);
- `src/server/v2`;
- package-builder;
- media-backup.

What did change: `health.ts` (R05, V2_REQUIRED_OBJECTS now 8 entries for 0024–0031), the upgrade rig, one `run.sh`
comment, and the RUNBOOK.

| Check (HEAD `4ecfd8e`) | Result | Receipt |
|---|---|---|
| tsc, eslint | 0, 0 | `EV/drift/chain-4ecfd8e.progress` |
| Unit (incl. preflight exit codes 0/2/3/4, 0031 hash pin, health objects) | 1841 passed | same |
| Python media-backup | 122 OK | same |
| Catalog self-test | 0 | same |
| Exact V1 image gate | `EXACT_VERIFIED` sha256:f3000c6b… | `EV/drift/v1check-exact-4ecfd8e.log` |
| Wrong image | `BLOCKED proof_rejected` (expected) | `EV/drift/v1check-wrong-4ecfd8e.log` |
| Full integration and media-history integration | see the coordinator report (run under the heavy lock) | `EV/drift/integration-4ecfd8e/` |

Media versioning:
- Existing coverage:
  - `media_rebind` is refused at assembly;
  - media-history integration (5 strategies);
  - publish correction keeps the v1 run;
  - editions are pinned by sha256.
- Gap found and closed: install-time immutability (MH-2). The new test is
  `tests/unit/v2-p082-media-store-install.test.ts` (4 tests, through the real CLI). It checks that:
  - install is read-only;
  - a repeat install is a no-op;
  - a new audio version lands in its own entry;
  - a tampered entry or release file fails with `store_entry_conflict` and changes nothing.
- Child progress across an edition change is covered by the existing media-history and publish-correction
  integration tests. No new evidence was added for it.

## 3. Backup/restore and monitoring

- **R61 (new, NOT MET).** `deploy/ovh/backup/tests/run_all.py` fails 1/133 (`EV/backup/unit-offline`, exit 1).
  - `test_frozen_migrations_unchanged_by_this_branch` pins the migrations to `46b9e7d`.
  - V2 adds 0024–0031, so the CI job `release-ops-tests` fails on every V2 candidate.
  - The DB recovery broker has not been reviewed or rehearsed for the `teka_v2*` schemas.
  - The test was not modified: changing a frozen pin needs a reviewed decision.
  - A recovery-lab run (`integration_recovery_docker.py` on the V2 tree) is queued behind the heavy lock
    (`EV/backup/recovery-4ecfd8e.progress`). Its result belongs to the coordinator report, not to this draft.
- **G6 procedure gap.** In `docs/v2-phase06/G6-CAPTURE-PROCEDURE.md`, Q5 and Q6 refer to queries "as on
  2026-12-06", and the container name filters are placeholders. The 2026-12-06 evidence does not record those
  queries or filters verbatim.
  - Known names: `footrdc-prod-wp`, `sportrdc-prod-wp`, Teka `tootiye-prod-web`. The MariaDB container name is
    unknown.
  - The capture session has to fill these in read-only. They were not invented here.
- The capture was **not run and not extrapolated.**

Owner items:
1. R48: OVH off-site backup decisions, then the first real off-site drill.
2. R49: a real restore drill into a NEW database, and RTO approval.
3. R50: the G6 14-day monitoring capture, not before **2026-12-12T15:40Z**, read-only, with the Grafana UI opened by
   the owner. Plus the Better Stack export (owner).
4. Confirm that the DB VPS backup includes the `teka_v2*` schemas (not verified).
5. R53: name the watcher and stopper; authorize a read-only alert check.

## 4. Sep 2026–Jan 2027 reconciliation scaffold

Tool: `scripts/v2/release-candidate/reconcile_candidate.py`.
- Tests: 7 OK (`EV/reconciliation/tests-187ad18/`).
- Rules R1–R8 are written in the module docstring.
- Output is a proposal only.
- An unresolved defective or suspected recording is never included, and a human `include` cannot override this.
- AUTO_PASS is never treated as human acceptance.
- The 08.1 disposition is a floor that only a human lesson decision can relax.

Baseline run: `EV/reconciliation/baseline-187ad18/candidate-reconciliation.{json,md}`, with SHA256SUMS. Inputs:
- `lessons-318.json` (`5bf1d4ed…`);
- 08.1 `results.json` (`c3edafd9…`);
- owner export `teka-controle-08-…-07-12-38-033Z.json` (`a62edbfb…`).

| | 08.1 baseline | 08.2 baseline |
|---|---|---|
| include (pending global human gates) | 291 | 252 |
| replace (none ready: no correction accepted by a human yet) | 11 | 36 |
| exclude | 16 | 30 |

- **What moved lessons out of include:** mostly the 48 AUTO_FAIL files, which no human has decided on (R2), plus 21
  recordings that the owner refused or asked to regenerate (R1).
- **Effect of the owner export alone:** it moves 5 lessons to exclude (see `without-owner-export.json` in the same
  folder).
- **What the owner export is not:** its 55 decisions are listening decisions. They are not pedagogical validation
  or publication approval.

## 5. Gates

`docs/v2-phase08/readiness/RELEASE-GATES.md` was updated for R45 and R61 only. Other rows were not re-verified.

| Status | Count |
|---|---|
| MET (local) | 19 |
| NOT MET | 11 |
| PENDING-HUMAN | 22 |
| PENDING-TIME | 2 |
| PENDING-OWNER-AUTHORIZATION | 7 |

No human, rights, operational or production gate was closed.
