# Teka V2 Phase 05-C: readiness

Updated 2026-12-06 by Claude Code (primary development and QA/QC agent since the owner's 2026-12-06 directive).
Branch `codex/v2-phase05c` in worktree `/Users/Apple/.codex/worktrees/teka-phase05c/teka_edu`, from Phase 05-B
`30ce3b3` (PASS WITH BLOCKERS). Validated candidate commit: `0790fb8` (recovery checkpoint); documentation/evidence
checkpoint on top of it: see `git log` (G8).
**V2 stays disabled in production. Nothing here authorizes deployment, migration, activation or any live change.**

## 1. Verdict

**Technical verdict (Claude Code): PASS WITH BLOCKERS.** The release tooling, recovery, exact-V1 rollback, operator
and regression evidence passed on local disposable infrastructure with fictional data. Named blockers (§4) prevent
Phase 06 production use until resolved: two release-tooling findings from the fresh-context review, the capacity
media-abort finding, and the owner, rights, qualified-human and monitoring gates. **Recommendation for Phase 06: HOLD**
authorization of any production stage until §4 B1–B2 are fixed and re-verified and G4/G5 have signed records;
`PHASE-06-PROPOSAL.md` stays a proposal.

Review independence: the verdict rests on deterministic test receipts (§2) plus one fresh-context Claude reviewer
session that read the production-relevant diff only (no tests run by it). No Codex verification exists for Phase
05-C's closing work. Codex's interrupted session produced the earlier receipts reused here; each was re-checked
against its archived log or JSON.

## 2. Results (local, disposable, fictional data; none is production)

| Area | Result | Evidence |
| --- | --- | --- |
| Typecheck, lint | Clean on `0790fb8` | `evidence/closing/typecheck.txt`, `lint.txt` |
| Unit tests | **1494 passed** (60 files) on `0790fb8` | `evidence/closing/unit.txt` |
| PostgreSQL integration | **902 passed, 21 guarded skips, 0 failed** on `0790fb8`: consolidated run 901 passed + 1 failed (`mail-outbox` real-Mailpit test: lab Mailpit container was down because Docker was stopped); the file was rerun alone after starting that local container: 37/37 | `evidence/closing/postgres-consolidated.txt`, `postgres-mail-rerun.txt` |
| Guarded production-purpose suite | **21/21** in a throwaway cluster | `evidence/closing/postgres-purpose.txt` |
| Python release tooling | **154 passed** | `evidence/closing/python-tooling.txt` |
| Release selftest | 4/4 offline guard groups OK | `evidence/closing/release-selftest.txt` |
| Candidate web image | Built from `0790fb8`: `sha256:59b077cf…258e9`, linux/amd64, user `node` (local tag `teka-p05c-web:local`, not pushed) | `evidence/candidate-web-image.txt` |
| Fake-Docker release scenarios | 513 assertions passed (default-disabled, lock, enable/disable, rollback) | `evidence/fake-docker-scenarios.txt` |
| Signed operator, exact rig | **28/28** incl. 8 negative guards; calendar, emergency off, signed publish, invite, read-only before on, revoke, final off, least privilege | `evidence/operator-exact/run.txt`, `operator-summary.json` |
| Exact V1 rollback image | Production release `17d3b785`, manifest `sha256:f3000c6b…09ec7d`, linux/amd64; archive `sha256:d297b05f…e2143` re-hashed 2026-12-06 (match, not re-downloaded); smoke 29 PASS + 1 NOT_EXECUTED by design (V1 has no V2 routes) | `evidence/rollback-image.json`, `operator-exact/` |
| V1 behaviour after V2 migration | Sign-in, profile, household, child, history; tampered 401, no edge proof 403, other family 404; 27 journal rows and 31 V2 relations unchanged | `evidence/ref/exact-v1-session.json`, `ref/exact-v1-fingerprints.json` |
| Encrypted DB + media recovery | All executed stages passed; fixture RTO 10351 ms, RPO window 874 ms (**not production figures**) | `evidence/recovery/summary.json` |
| Sustained load (0.75 CPU / 512 MiB) | 5 and 10 children, ~5 min each: 0 OOM, 0 HTTP errors, 0 write failures, p95 ≤ 266 ms, peak 192 MiB; **finding:** 21 / 57 media `ERR_ABORTED` (cause unconfirmed) | `CAPACITY-DECISION.md` §5.1.1, `evidence/sustained/` |
| Owner review page | 18/18 browser checks; 22 editions, 1255 byte-backed media; served unchanged at `http://127.0.0.1:4391/phase05c/consolidated-review.html` | `evidence/browser-gallery.json` |

## 3. Gates

| # | Gate | Status |
| --- | --- | --- |
| G1 | Consolidated regression on the final candidate | **MET** (`0790fb8`; §2 rows 1–6) |
| G2 | Production-shaped rehearsal on the exact V1 image | **MET locally**, with B2 (V1 *migrator* cannot operate on the V2 schema) and progress replay through V1 `NOT_EXECUTED` by design |
| G3 | Security, migration, isolation, media-integrity, release-tool checks | **MET with findings** B1, B3 (§4) |
| G4 | Rights clearance (voice, model, datasets, illustrations, Oka art) | **OPEN** (owner/legal); sources in `evidence/media-rights-verification.md` |
| G5 | Educator review, French listening, supervised PS/MS/GS child tests, device and accessibility tests | **OPEN** (qualified humans) |
| G6 | Monitoring history, alert evaluation, SportRDC OOM attribution | **PARTIAL**: ~7.75 days Grafana, not 14; Better Stack history not accessible (team t636658 redirects to empty t637547; owner fallback to Grafana + incident records accepted); Sport OOM cause unattributed, caps unchanged |
| G7 | Sustained multi-household load with writes | **MET with finding** B4 (media aborts; shorter than the planned 20 min per size) |
| G8 | Clean Git checkpoint | **MET** locally (`0790fb8` + closing checkpoint); not pushed |
| G9 | Pilot households (≤ 5), calendar start strategy, Phase 06 authorization | **OPEN** (owner) |

## 4. Blockers before any Phase 06 production stage

- **B1 (important, release tooling).** `deploy/ovh/compose.migrator-v2.yaml:14` accepts any `TEKA_MIGRATOR_IMAGE`, so a mutable
  local tag could run the signed operator; operator input and media host directories are not ownership-checked. Fix: a
  small wrapper (or `teka-release.sh` subcommand) that requires `sha256:` IDs and checks owner/mode, then rerun the
  operator rig. Same pre-existing pattern in V1 `compose.migrator.yaml`.
- **B2 (important, rollback).** After migrations 0024–0026, the exact V1 *migrator* image refuses the database (extra
  schemas). Web rollback to V1 works (proven); database-operations rollback needs a documented path (V2-aware migrator
  for V1 operations, or restore of the pre-migration encrypted backup).
- **B3 (minor).** `v2-disable` refuses on a leftover lock or image mismatch and exits 0 without `releases/`; the database
  switches remain the alternative emergency path. `run.ts` selects the V1/V2 schema rule from the database itself
  (fails closed). A refused run can leave `releases/v2.env.next` (no secrets).
- **B4 (capacity).** Media `ERR_ABORTED` counted as real failures; cause unconfirmed. Rerun with the fixed counter and
  a cause check (and the full 20 min per size) before relying on the 10-child figure.
- **Human/owner:** G4, G5, G6 residual, G9.

## 5. Not claimed

No educator, rights, listening, device or child-test result. No production measurement, no production RTO/RPO, no
amd64 load figure. The local review data is fictional and is not an approval.
