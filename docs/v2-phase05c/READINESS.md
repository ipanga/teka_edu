# Teka V2 Phase 05-C: readiness (OWNER DRAFT, results recorded, no verdict)

Updated 2026-12-06 on `codex/v2-phase05c` from checkpoint `30ce3b3` (Phase 05-B, PASS WITH BLOCKERS). Working tree uncommitted.
**No final verdict is issued and no PASS is claimed.** Verdict slot: `[ PENDING: Codex independent verdict ]`.
V2 stays disabled in production. Nothing here authorizes deployment, migration, activation or any live change.

## 1. Recommendation

**HOLD.** Technical results below are recorded and favourable, but the rights, educator/child review, operational and owner
gates are open, and two technical items are still running or pending (§3 G7, G2 optional proof). Phase 06 is only a proposal
(`PHASE-06-PROPOSAL.md`).

## 2. Results recorded 2026-12-06 (local, disposable, fictional data; none is production)

Evidence paths are relative to this folder and are populated at the final checkpoint from sanitized scratch receipts.
`ref/…` files are the authoritative short references.

| Area | Result | Evidence |
| --- | --- | --- |
| Consolidated PostgreSQL suite | 902 passed, 21 guarded skips; closes the previously failed assertion | `evidence/postgres-consolidated.txt` |
| Unit tests | 1494 passed | `evidence/unit.txt` |
| Python release tests | 154 passed | `evidence/python-release.txt` |
| Offline fake-Docker scenarios | 513 assertions passed | `evidence/fake-docker-scenarios.txt` |
| Operator image | Actually built Linux image ran the calendar dry run under `--network none` | `evidence/operator-calendar-dry-run.txt` |
| Compose rendering | Rendered output matches the closed default, read-only media mount and capability drops | `evidence/compose-render.txt` |
| Review page, browser | 18/18 checks; 22 editions across 15 dates; 1255 byte-backed hashes including 52 new | `evidence/browser-gallery.json` |
| Encrypted DB + media recovery (separate local run) | All executed stages passed. Fixture RTO 10351 ms, measured fixture RPO window 874 ms | `evidence/recovery/summary.json` |
| Exact V1 image, local artifact and live manifest | Cross-checked: manifest `sha256:f3000c6b…09ec7d`, release `17d3b785…`, linux/amd64, 10 layers, archive `sha256:d297b05f…e2143` | `ref/image-archive-proof.json` |
| Real V1 fallback stage (separate) | Pinned real PostgreSQL TLS; readiness 200; actual V1 sign-in, profile, household, child and history route all passed (10/10 checks, incl. 401 / 403 / 404 negatives) | `ref/exact-v1-session.json` |
| V1 data preservation after V2 schema | 31 V2 relations unchanged; 59 public tables never lost rows; 27 migration journal rows identical (independent check) | `ref/exact-v1-fingerprints.json` |

**Do not read the recovery figures as production RTO / RPO.** They are timings of a small fictional fixture on one machine
(`ROLLBACK-REHEARSAL.md`). Total-loss recovery on production data, volume and network is unmeasured.

## 3. Phase gate items, by actor group

Status values: PENDING (no evidence), PARTIAL, RECORDED (result exists, awaiting Codex verdict), MET (Codex only).
The evidence slot is filled by Codex.

### Technical (Codex)

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| G1 | Consolidated PostgreSQL regression on the final candidate | RECORDED | §2 row 1 |
| G2 | Production-shaped rehearsal on the exact V1 image: recovery, V1 fallback, V1 data preserved | PARTIAL | §2 rows 8–11. Pending: final strictly integrated operator test (optional exact operator proof, `evidence/operator-exact/` `[ PENDING ]`). Progress write and V2 behaviour on V1 stay `NOT_EXECUTED` |
| G3 | Security, migration, isolation, media-integrity and release-tool checks | RECORDED | §2 rows 2–7; `QA-QC.md` §3 |
| G7 | Sustained multi-household load with writes at 5 children (10 as stress) | PENDING, **running** | `evidence/sustained/` `[ PENDING: results of the run in progress ]` |
| G8 | Clean Git checkpoint of the final candidate | PENDING | `[commit sha]` |

### Owner and legal

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| G4 | Rights clearance: voice, model, datasets, illustrations, shared Oka art | PENDING, **no clearance** | Primary sources collected: `ref/media-rights-verification.md`, summarized in `MEDIA-AND-EDUCATOR-REVIEW.md` |
| G9 | Pilot households (max 5), calendar start strategy, Phase 06 authorization | PENDING | `[owner record]` |

### Qualified human review

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| G5 | Cycle 1 educator review, French listening review, supervised PS / MS / GS child tests, device and accessibility tests | PENDING | `[signed review records]`. The 18/18 browser pass is a technical page check, not a review |

### Operational

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| G6 | Monitoring history, alert evaluation, Sport OOM attribution | PARTIAL | `CAPACITY-DECISION.md` §6.0. About 7.75 days (11,164 one-minute samples), not 14. Better Stack history unavailable (access restricted; owner fallback is Grafana plus the historical incident record; **no further owner request**). Application-specific alert evaluation not proven |

## 4. Remaining blockers by actor group

- **Codex:** G7 result, G8 checkpoint, final verdict, optional exact operator proof.
- **Owner / legal:** G4, G9.
- **Qualified humans:** G5.
- **Operations:** G6 residual (no 14-day series, no Foot match-day peak, no PHP-worker or PostgreSQL connection history).

## 5. Not claimed

No educator, rights, device or child-test result. No clearance of any voice, dataset or artwork. No production measurement of
V2 and no production RTO / RPO. No full 14-day series. The local review data is fictional and is not an approval.
