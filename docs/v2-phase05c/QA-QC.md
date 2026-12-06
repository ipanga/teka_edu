# Teka V2 Phase 05-C: QA/QC (results recorded, not verified)

Updated 2026-12-06. Verdict slot: `[ PENDING: PASS / PASS WITH BLOCKERS / FAIL, issued by Codex ]`. Results below are
**recorded, not verified by Codex**. Evidence paths are relative and populated at the final checkpoint from sanitized
scratch receipts. `PENDING` means not yet run or not yet recorded.

## 1. Rules

- Reuse Phase 05-B evidence only where the component is unchanged (record the unchanged-file proof in the slot).
- One consolidated regression run on the final candidate; focused reruns do not close G1.
- Disposable infrastructure and rehearsal credentials only. No production access.

## 2. Candidate

| Item | Value |
| --- | --- |
| Baseline | `30ce3b3` (Phase 05-B) |
| Branch | `codex/v2-phase05c` |
| Candidate commit | `[ PENDING ]` (working tree is uncommitted) |
| Exact V1 image | manifest `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d`, release `17d3b785537f8e0f70661386e819fdc2bfcdbef1`, linux/amd64 (`ref/image-archive-proof.json`) |

## 3. Results

| Area | Check | Result | Evidence |
| --- | --- | --- | --- |
| Static | Unit and Python release tests | 1494 unit passed; 154 Python release tests passed. Types, lint, shell syntax: `PENDING` (not recorded) | `evidence/unit.txt`, `evidence/python-release.txt` |
| Database | Consolidated PostgreSQL suite incl. the previously failed assertion | 902 passed, 21 guarded skips; assertion closed | `evidence/postgres-consolidated.txt` |
| Migration | Forward migration on the V1 shape | 31 V2 relations unchanged; 59 public tables without row loss; 27 journal rows identical (independent check) | `ref/exact-v1-fingerprints.json` |
| Security | Least-privilege roles, pinned TLS, signature checks, default-disabled | Inside the PostgreSQL suite and the recovery / V1 runs (pinned real PostgreSQL TLS); no separate receipt | `evidence/recovery/summary.json` |
| Isolation | Household isolation, revocation, emergency deactivation | V1 side passed: other family's household 404, tampered session 401, missing edge proof 403. V2 revocation / deactivation beyond the recovery run: final integrated operator test `PENDING` | `ref/exact-v1-session.json` |
| Media | Exact-hash registry, manifest verification, review page | Browser 18/18; 22 editions across 15 dates; 1255 byte-backed hashes incl. 52 new | `evidence/browser-gallery.json` |
| Release | Locking, one-shot operator, repeated deploy, rollback | 513 fake-Docker assertions passed; Compose render matches closed default / read-only mount / caps; built Linux operator ran the calendar dry run under `--network none` | `evidence/fake-docker-scenarios.txt`, `evidence/compose-render.txt`, `evidence/operator-calendar-dry-run.txt` |
| Rehearsal | Encrypted DB + media recovery (local, fictional) | All executed stages passed; fixture RTO 10351 ms, RPO window 874 ms. **Not production figures** | `evidence/recovery/summary.json` |
| V1 preservation | Exact V1 image on the forward-migrated schema | Pinned TLS, readiness 200, sign-in, profile, household, child, history route: 10/10 | `ref/exact-v1-session.json`, `ref/image-archive-proof.json` |
| Load | Sustained multi-household run with writes | **Running**; results `PENDING` | `evidence/sustained/` |

## 4. Known open items

- Sustained load run in progress (`CAPACITY-DECISION.md` §5). Optional exact operator proof and the final strictly integrated operator test are pending (`evidence/operator-exact/`).
- `NOT_EXECUTED` by design: progress writes and V2 behaviour through the V1 image; populated history content (`ROLLBACK-REHEARSAL.md`).
- Monitoring: about 7.75 days observed, not 14; Better Stack history not accessible (`CAPACITY-DECISION.md` §6.0).
- Review data is local and fictional; it yields **no approvals**.

## 5. Human gates (not QA-closable)

Rights clearance, educator and French listening review, supervised child tests, device tests: `READINESS.md` G4, G5.
