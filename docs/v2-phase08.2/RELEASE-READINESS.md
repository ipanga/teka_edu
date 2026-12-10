# Phase 08.2 release readiness (2026-12-10; readiness stream + coordinator §6)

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
| `564dfd1` | This document; RELEASE-GATES R45 and R61 |
| `c111f98`, `6a1c017` | R61: reviewed migrations allowlist; V2 characterization of the recovery broker |
| `48b2326`, `49c3bdf` | Gate recount, R61 findings, R03 count reconciled |
| `e418a1e`, `d3eb6c0` | R61: broker V2 scope, recovery lab V2 + rollback-0031 |
| `e4d326a` | Lab label fix, R61 MET (local) |
| `6a9f2a9` | Review MINOR-5: most cautious automated status wins across files, in any order |
| `8934a20` | Review MINOR-3/4: lost-source plan `teka-recovery-lost-reset/2` pinned; retired plan ids refused; TR053 switch-table shape |
| `bda587b` | Review NOTE: migrations guard fails when 46b9e7d is unreachable unless a shallow clone is declared (CI declares it) |
| `04413e7` | Review MINOR-2: scope refusal at load moves bundle and approval copies to `rejected/` |
| `34bb448` | Review MINOR-1 + NOTEs: signed `expected_final_tag`; lineage non-object refused; GitHub mode refuses offline scope keys |
| `aa9e492` | Review NOTE: package-builder refuses a symlink inside a store entry |
| `ae2c785` | RUNBOOK §6b: first scope after rollback to legacy; final tag |
| (this commit) | Gates and this document after the fresh-context review fixes |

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

The installation, the P1 amendment and any key use stay owner-authorized steps.

**After the fresh-context review (`ddd2baf..e4d326a`: no BLOCKER, no MAJOR).**
- `34bb448`: the proposal's §4b `expected_final_tag` is now a signed field (required in the subsequent scope,
  optional in the first). `load` records it as `EXPECTED_FINAL_TAG`; `deploy` re-checks it against the re-verified
  record; `teka-dbops.sh migrator … -- migrate` refuses unless exactly one operator-typed `--expect-final-tag` equals
  it (subsequent evidence without it is refused). Also: a non-object GitHub compare response is refused (no
  AttributeError); a GitHub-mode verifier output carrying `release_scope`, `replaces_*` or `expected_final_tag` is
  refused.
- `04413e7`: a scope refusal at load moves `releases/bundles/<sha>` and `releases/approvals/<hash>` to `rejected/`
  (unique stamp with the PID), like a verification failure; the message says so.
- `ae2c785`: RUNBOOK §6b states that after a rollback to legacy a first-scope record is valid again, with a fresh
  owner signature.

| Check (after the fixes) | Result | Receipt |
|---|---|---|
| `test_offline_approval` / `test_teka_release` / `test_workflows` / `test_v2_tooling` / `test_offline_qa` | 37 / 92 / 19 / 40 / 22 OK | `EV/r45/py-34bb448/` |
| Shell scenarios | 937 passed / 0 failed (896 at `04413e7`) | `EV/r45/sh-34bb448/`, `EV/r45/sh-04413e7/` |
| End-to-end rehearsal | 38 PASS / 0 FAIL | `EV/r45/rehearsal-34bb448/` |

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

- **R61 (new, NOT MET; CI part fixed locally).**
  - The guard `test_frozen_migrations_unchanged_by_this_branch` was added with the recovery broker (`d3ac6c4`): the
    broker builds its trusted reference from the exact migrations. It pinned the migrations to `46b9e7d`, so the
    offline suite and CI `release-ops-tests` failed on every V2 tree (`EV/backup/unit-offline`, 1/133).
  - `c111f98` keeps the guard and replaces the bare pin with a reviewed allowlist: the 46b9e7d set byte-for-byte
    (48 files), the 46b9e7d journal entries as an unchanged prefix, and only 0024–0031 + snapshots + journal pinned
    by sha256. The pins are identical at `79bbfdf` and `ddd2baf`; 0030 and 0031 equal the `production-db.ts` journal
    pins. A second test refuses a tampered, extra or removed file and a rewritten journal entry.
  - `run_all.py --with-network-suites`: 135 OK at `6a1c017` (`EV/backup/unit-offline-6a1c017/`).
  - **Broker V2 scope (`e418a1e`, lab `d3eb6c0`).** The data scope now covers the reviewed V2 schema sets; every V2
    table is classified (30 kept, 3 runtime toggles) and anything else refuses; V2 content is in the signed manifest;
    the plan `teka-recovery-reconcile/3` keeps `/2` byte-identical and adds a V2 part that turns every V2 switch off
    (TR052 and `verify` prove it); V1 archives keep every refusal. Design: `deploy/ovh/backup/RECOVERY_RUNBOOK.md` §7a.
  - Offline suites 146 OK (`EV/backup/unit-offline-d3eb6c0/`). Two-cluster lab with fictional V2 learner rows and
    switches ON at the source: normal 168/168 PASS; `--rollback-0031` 169/169 PASS (current tree refused, bundle from
    the reviewed 0030 tree) (`EV/backup/recovery-lab-d3eb6c0-*.log`).
  - After the fresh-context review (no BLOCKER/MAJOR), `8934a20`: lost-source plan id `teka-recovery-lost-reset/2`
    (sha256 pinned in `test_lost_source_unit.py`); retired ids refused with their own codes (documented in
    `RECOVERY_RUNBOOK.md` §7a "Plan ids, /2 → /3 transition"; no real generation of a retired plan exists); TR053
    refuses a V2 switch table whose columns differ from the reviewed name:type list. `bda587b`: the migrations guard
    fails if 46b9e7d is unreachable unless a shallow clone is declared (CI sets the flag; its allowlist part still runs).
  - Reruns at `ae2c785`: offline suites 148 OK (`EV/backup/unit-offline-ae2c785/`); lab normal 168/168 and
    `--rollback-0031` 169/169 PASS (`EV/backup/recovery-lab-ae2c785-*.log`, `SHA256SUMS-ae2c785`); unit 1842 passed
    and tsc 0 (`EV/drift/unit-ae2c785.log`, `tsc-ae2c785.log`).
  - Not run: the LOST-SOURCE and total-loss labs on the V2 tree (lost-source lab image not present locally, not
    pulled). R61 is MET locally; the review fixes are self-checked only.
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
- Tests: 7 OK (`EV/reconciliation/tests-187ad18/`); after review MINOR-5 (`6a9f2a9`) the most cautious automated
  status wins across all status files in any argument order (AUTO_FAIL > HUMAN_REVIEW_REQUIRED > UNVERIFIED >
  AUTO_PASS; a newer automated run never clears an AUTO_FAIL): 7 OK (`EV/reconciliation/tests-6a9f2a9/`), baseline
  rerun unchanged at 252 / 36 / 30 (`EV/reconciliation/baseline-6a9f2a9/`).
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

`docs/v2-phase08/readiness/RELEASE-GATES.md`: R45 and R61 updated; the counts table was stale (R03, R04, R05, R09
and R10 had been updated by the Phase 08 relfix but were still counted NOT MET). Their evidence was re-checked and
the table recounted from every row (see "Phase 08.2 re-verification" in that file).

| Status | Count |
|---|---|
| MET (local) | 24 |
| NOT MET | 5 (R24, R30, R44, R48, R49) |
| NOT APPLICABLE | 1 (R09) |
| PENDING-HUMAN | 22 |
| PENDING-TIME | 2 |
| PENDING-OWNER-AUTHORIZATION | 7 |

No human, rights, operational or production gate was closed.


## 6. Reconciliation with the Phase 08.2 audio results (coordinator, 2026-12-10)

Run r4 uses the same scaffold (`scripts/v2/release-candidate/reconcile_candidate.py`, unchanged) with these inputs:
- `lessons-318.json`;
- the 08.1 `results.json` (sha c3edafd9…);
- the 2026-12-10 owner export (sha a62edbfb…);
- a Phase 08.2 status file built by `p082-results-r4/build-status.py` from:
  - the verifier's « plus » what-if (`phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl`; proposals only, and the most cautious status wins);
  - the speech binding r3 (`phase082/speech/regen-combined-r3/bind/binding.json`: 225 candidates, each keyed on the replaced ref and sha).

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/reconciliation/p082-results-r4/`
(with SHA256SUMS). Runs r1–r3 are kept. r1 is superseded because its correction rows used the candidate ref instead of the replaced ref. r2 and r3 predate the last regenerations.

| | 08.1 | 08.2 baseline (08.1 + export) | **08.2 r4** |
|---|---:|---:|---:|
| include (pending the global human gates) | 291 | 252 | **228** |
| replace (all **not ready**: candidates need listening and owner acceptance) | 11 | 36 | **73** |
| exclude | 16 | 30 | **17** |

- The 17 exclusions:
  - 16 are `missing_asset` (no genuine sound for a scored item: animals, instrument, phonemes awaiting a human recording);
  - 1 is 2026-09-03 GS. Its 4 owner-requested COMPARE regenerations exist (@2), but the lesson's sources are byte-pinned in `scripts/v2/september.ts`, so binding them needs an owner-authorized new edition.
- Include fell from 291 to 228 because the « plus » what-if turned 63 stored files into suspected defects. No human has decided on them, so their lessons are now `replace` (not ready), with the regenerated candidates waiting for listening.
- No lesson is `ready`. The candidate set (228) is a proposal and nothing in it is approved.
