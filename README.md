# Teka Edu

French-first, parent-guided supplementary home learning for Petite Section (PS) and Grande Section (GS) in the DRC, 2026-2027. This repository is the from-scratch rebuild. Since Phase 3A it contains the first local application (Next.js 16, Better Auth, Drizzle, PostgreSQL 17, Docker Compose); it is **local only** and not deployed. Runbook: [`docs/phase3a/README.md`](docs/phase3a/README.md).

## Current status (2026-10-28)

**Phase 3C is accepted by the owner (2026-10-28) within its verified local-development scope** (accepted head `de339f7`; pre-production blockers remain mandatory). **Phase 3D (pedagogical editorial administration, monthly content approval and Resend transactional e-mail) is authorised**, in batches 3D.1–3D.3, and stops after 3D.

- Branch `codex/phase3d-editorial-resend` (from `de339f7`). Plan [`docs/phase3d/IMPLEMENTATION_PLAN.md`](docs/phase3d/IMPLEMENTATION_PLAN.md) and [`docs/phase3d/CONTRACT_REVIEW.md`](docs/phase3d/CONTRACT_REVIEW.md) (Root's architecture gate passed). 3D.1 e-mail source implemented and corrected for Root's six SQL-review findings ([`docs/phase3d/MAIL_DELIVERY.md`](docs/phase3d/MAIL_DELIVERY.md)); migration 0016 **applied to the isolated D stack and frozen**, and the D stack is up. **Root's local D1 gate passed: PASS WITH BLOCKERS (local D1 only)** on source 412 `ef2cdd9c…`. It covers real PG 568 / 568 (the failed first run is kept), Root's D1-relevant Mailpit browser run 46 / 46 (privacy gate 47, 72 a11y rows, 0 axe), type, lint, build and preservation. Curated evidence: [`docs/phase3d/evidence/codex/d1/`](docs/phase3d/evidence/codex/d1/COPY_MANIFEST.json). After Root's actual-index review, D1 was **committed as `179c191`** « Integrate transactional email providers and durable notices » and pushed normally; its **actual exact-head CI run [40679254103](https://github.com/ipanga/teka_edu/actions/runs/40679254103) succeeded** (job 122785439432, all 24 steps: unit 529, integration 568, remote E2E 68, 208 a11y rows, 0 axe violations; D1 only). **3D.2 (editorial backend): Root's local D2 backend gate is PASS WITH BLOCKERS, local D2 backend only** ([`docs/phase3d/EDITORIAL_BACKEND.md`](docs/phase3d/EDITORIAL_BACKEND.md) §21; evidence [`docs/phase3d/evidence/codex/d2/`](docs/phase3d/evidence/codex/d2/COPY_MANIFEST.json)).
  - Root's independent checks on the final source gave unit 571, full integration 627 / 627 and both privacy gates.
  - The frozen migrations 0017 / 0018 / 0019 are applied to the isolated local D canonical database. It now has 20 migrations and 59 tables, the 11 editorial tables are empty, and it holds no content, user, staff grant or outbox row.
  - The editorial feature is off by default, and staff functions stay disabled.
  - The D2 index is staged for Root's review. The D2 commit, push and CI are pending.
  - The consolidation-session exception applies to fictional fixtures only. The real policy is a pre-authoring gate before any real monthly lessons (R81).
- 3D.3 (French editorial interface, full QA, report, final CI) is outstanding. No Resend delivery or production readiness is proved. Phase 3D is not complete and not owner-accepted.
- Resend is the confirmed future production e-mail provider. `notify.tootiye.com` is verified in Resend as reported by the owner; the API key exists but was not supplied to Codex or Claude; intended sender `Teka Edu <notifications@notify.tootiye.com>`. Mailpit stays for local development and CI. No real e-mail is sent through Resend in 3D without a separate authorisation.
- Still not authorised: actual monthly lessons, production, the full Superadmin, Flutter, Phase 4.

The rest of this section is history.

**Phase 3C (curriculum integration, learning sessions, observations, individual progress): scoped local verdict PASS WITH BLOCKERS (local development). Owner acceptance then pending (since accepted, above); pre-production blockers remain; stop after 3C.**

- Batches 3C.1–3C.4 are on `origin/codex/phase3c-learning-engine`: `8108b1f`, `2f31ff6`, `4081d54`, and `de4fb7b` « Implement individual progress and parent learning flows ».
- Root's final independent local QA passes on source 384 `51dbbd38…`: unit 419, a single full E2E run of 80, 248 a11y audits, privacy gate 47, real PG 530 and a statistics oracle of 3279 field checks.
- The actual exact-head CI of `de4fb7b` succeeded: run [40607242298](https://github.com/ipanga/teka_edu/actions/runs/40607242298), all 23 steps successful (unit 419, integration 530, E2E 68, 208 a11y rows; the CI omits the 12 global visual cases).
- Report: [`TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md`](TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md). The documentation head's own CI is verified by Root out of band.
- No monthly lesson package exists: the canonical database has 0 lessons, and fictional lessons exist only in isolated test databases.

The rest of this section is history.

**Phase 3B is accepted by the owner (2026-10-27) within its verified local-development scope** (accepted head `afa3cdb`, exact-head CI run [40476860287](https://github.com/ipanga/teka_edu/actions/runs/40476860287) successful; pre-production blockers remain mandatory). **Phase 3C (curriculum integration, learning sessions, observations, individual progress) is authorised**, in batches 3C.1–3C.5, and stops after 3C. It is planned on branch `codex/phase3c-learning-engine` ([`docs/phase3c/IMPLEMENTATION_PLAN.md`](docs/phase3c/IMPLEMENTATION_PLAN.md)); implementation has not started. No monthly lesson package exists or is authorised.

The rest of this section is the Phase 3B delivery history.

**Phase 3A is accepted by the owner (2026-10-26) within its verified local-development scope** (final head `a6dbcf7`, remote CI run 40265855818 successful; not a production authorisation). **Phase 3B (child profiles, household permissions, RLS, account settings, staff MFA) is authorised; all authorised local features and QA are complete, and the final verdict is PASS WITH BLOCKERS (local development). It is not owner-accepted.** Branch `codex/phase3b-family-security`: batches 3B.1 and 3B.2 verified by Codex, committed as `4fa3755` and pushed (remote CI run 40368130811 successful; evidence: [`docs/phase3b/evidence/INDEX.md`](docs/phase3b/evidence/INDEX.md)). Batch 3B.3 (account settings, staff TOTP MFA) is implemented and committed as `e1808ea`, pushed normally.

- **Its exact-head CI run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) FAILED** at the integration privacy gate, after unit 268, integration 371 and the build had passed; E2E did not run. The run is kept in the record and not rerun.
- **Cause: P2 B3-CI-GITHUB-ANNOTATION-REDACTION.** GitHub annotation escaping and assertion truncation exposed parts of a gate sentinel. The **observed** exposure involved only a NONSECRET sentinel, but the gap could have affected credential-bearing values in failed test assertions. No real credential leak was observed or is claimed.
- **Correction:** three test-infrastructure files only, giving source `151ee638…` (296 files). Root's fresh full QA on that source passed historically: type, lint, build, unit 276, real-PG integration 371, a single full E2E run of 72, 216 a11y audits, and NONSECRET privacy controls (gate 36, prefix → 0, Playwright 31, parser 11).
- **Repair commit `5173dbc`** « Fix credential redaction in CI test reports », pushed normally. **Its CI run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973) FAILED** (job 122039407453).
  - Unit 276 passed.
  - Integration ran 370 passed / 1 failed of 371: the concurrent verification test got five 500s after PostgreSQL 23505 → 25P02 on the rate-limit row.
  - Build, privacy gate and E2E were skipped.
  - Not rerun; no pass claimed.
- **Cause and related findings (all P2):**
  - **B3-RATE-LIMIT-FIRST-INSERT-RACE:** a missing-row library INSERT aborted the request transaction.
  - **B3-NATIVE-RATE-KEY-SECRET:** a raw reset bearer was persisted in the rate-limit key.
  - **B3-NATIVE-RATE-CLEANUP:** a table-wide prune erased valid domain counters and could deadlock.
- **Fixes are in source `7eb0fffc…`** (298 files): an L0 family advisory lock, opaque `native:v1:` SHA-256 keys through Better Auth's documented `customStorage`, and a target-row-only UPSERT. There is no schema or dependency change.
  - Root's final local QA PASS: unit 278, integration 388, privacy gate 36, type, lint, build, probes, a single full E2E run of 72 (0 skipped / flaky / unexpected) and 216 fresh a11y audits.
  - Isolated B app republished as `f51c6832…`: runtime 10/10, actual HTTP 8/8, account review PASS.
  - **Committed as `ae5fce2`** « Make authentication rate limits atomic and opaque » after Root's actual-index review, and pushed normally.
  - **Its CI run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) on exact `ae5fce2` SUCCEEDED**, all 21 steps: unit 278, integration 388 (0 artifact hits), privacy gate 36, remote E2E 60 (0 artifact hits) ([Root receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)). The remote E2E list excludes the 12 global visual cases and the pinned-PDF hashes are skipped; Root's local full 72 / 216 a11y and pinned PDFs passed separately.
- **Next:** Root's review of the staged documentation index, then the documentation commit and its CI, which Root verifies after the push. Mandatory pre-production gates (R31, R48, security, legal/privacy, device/AT, SMTP, operational) remain; `STAFF_FUNCTIONS_AVAILABLE=false`.

Report (final verdict **PASS WITH BLOCKERS (local development)**; owner acceptance pending): [`TEKA_EDU_PHASE3B_CHILDREN_HOUSEHOLDS_AND_SECURITY_REPORT.md`](TEKA_EDU_PHASE3B_CHILDREN_HOUSEHOLDS_AND_SECURITY_REPORT.md); plan [`docs/phase3b/IMPLEMENTATION_PLAN.md`](docs/phase3b/IMPLEMENTATION_PLAN.md); isolated local stack and commands: [`docs/phase3b/README.md`](docs/phase3b/README.md). Phase 3C, later phases and any production change are not authorised.

Earlier: Phase 2 and Phase 2B are accepted by the owner (2026-10-26) with their documented limitations; Direction A « L'Atelier clair » is the approved design foundation. The table rows for 2 and 2B keep their delivery history; preservation record: [`docs/preservation/PHASE2_2B_ACCEPTED_BASELINE.md`](docs/preservation/PHASE2_2B_ACCEPTED_BASELINE.md).

| Phase | Status |
|---|---|
| 0 - Discovery | Accepted by the owner, 2026-10-25 |
| 1 - Pedagogical blueprint | **Accepted by the owner, 2026-10-25**. Approved educational baseline |
| 2 - Product design and prototypes | Authorised by the owner, 2026-10-25. **Design package complete, overall PASS; owner review pending.** Baseline preserved; prototypes and design docs in [`docs/design/`](docs/design/README.md); report [`TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md`](TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md). Claude self-QA 90/90, Codex independent review PASS (20 review categories). Direction A *proposed*, not approved. Design changes are local and uncommitted. Owner review on 2026-10-25: Direction A is the preferred foundation (final acceptance pending) |
| 2B - Family accounts, Superadmin, PWA architecture | **Authorised by the owner, 2026-10-25** (design and architecture only). **Scope complete; Codex final verdict PASS WITH BLOCKERS (production prerequisites); owner review and acceptance pending.** Prototypes [`prototypes/phase2b/`](prototypes/phase2b/index.html), docs [`docs/design/`](docs/design/README.md#phase-2b-family-accounts-superadmin-and-pwa) + [`docs/architecture/`](docs/architecture/README.md), report [`TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md`](TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md). Web/PWA approved. Uncommitted |
| 2 / 2B acceptance | **Accepted by the owner, 2026-10-26**, with documented limitations (Phase 2B blockers remain implementation/pre-production work, not claimed as tested). Full evidence archived locally; curated images committed |
| 3A - Local foundation, database, authentication | **Authorised by the owner, 2026-10-26. Implemented on `codex/phase3a-foundation-auth`; Codex interim findings corrected (correction-03, quality-04); Codex's independent final local review: PASS WITH BLOCKERS for pre-production requirements (evidence in [`docs/phase3a/evidence/codex/`](docs/phase3a/evidence/codex/README.md)); committed as `1fea46df25eadb0d4c9ba2043a0ca656cb067cda` and pushed; first remote CI run [40258019495](https://github.com/ipanga/teka_edu/actions/runs/40258019495) succeeded (Codex review PASS); ready for owner review; not accepted by the owner.** Report [`TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md`](TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md) |
| 3A acceptance | **Accepted by the owner, 2026-10-26**, within its verified local-development scope (closure commit `a6dbcf7`; remote CI run [40265855818](https://github.com/ipanga/teka_edu/actions/runs/40265855818) successful); pre-production requirements remain |
| 3B - Children, household permissions, RLS, account settings, staff MFA | **Authorised by the owner, 2026-10-26. All authorised local features and QA complete.** 3B.1 + 3B.2: `4fa3755`, CI success. 3B.3: `e1808ea` pushed; exact-head CI run 40453505332 **failed** (integration privacy gate; E2E not run). Test-infrastructure correction `151ee638…` passed Root's fresh full QA historically; repair commit `5173dbc` pushed; CI run 40459158973 **failed** (integration 370/371, rate-limit first-insert race; build, privacy gate and E2E skipped). Three P2 rate-limit storage findings are fixed in `7eb0fffc…` (Root's final local QA PASS: unit 278, integration 388, full E2E 72, 216 a11y; B app `f51c6832…`), committed and pushed as `ae5fce2`. Its exact-head CI run 40471883176 **succeeded** (all 21 steps; unit 278, integration 388, privacy gate 36, remote E2E 60). **Final verdict PASS WITH BLOCKERS (local development; pre-production gates remain); not owner-accepted** |
| 3B acceptance | **Accepted by the owner, 2026-10-27**, within its verified local-development scope (head `afa3cdb`; CI run 40476860287 successful); pre-production blockers remain |
| 3C - Curriculum integration, learning sessions, progress | **Authorised by the owner, 2026-10-27** (batches 3C.1–3C.5). Implementation committed and pushed (`de4fb7b`); Root's final local QA PASS; exact-head CI run 40607242298 successful; verdict PASS WITH BLOCKERS (local development), report [`TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md`](TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md) |
| 3C acceptance | **Accepted by the owner, 2026-10-28**, within its verified local-development scope (head `de339f7`; final CI run 40612445327 successful per Root); pre-production blockers remain |
| 3D - Editorial administration, monthly approval, Resend e-mail | **Authorised by the owner, 2026-10-28** (batches 3D.1–3D.3). Root's architecture gate passed; 3D.1 e-mail integration implemented, 0016 applied to the isolated D stack and frozen; Root's local D1 gate PASS WITH BLOCKERS (local D1 only); D1 committed `179c191`, exact-head CI run 40679254103 successful (24 steps); 3D.2: Root's local D2 backend gate PASS WITH BLOCKERS (local D2 backend only; unit 571, integration 627 / 627, privacy 24 + 25; 0017–0019 frozen and applied to the isolated D canonical database, 20 migrations, editorial tables empty); D2 index staged, commit / push / CI pending; 3D.3 outstanding ([`docs/phase3d/MAIL_DELIVERY.md`](docs/phase3d/MAIL_DELIVERY.md), [`docs/phase3d/EDITORIAL_BACKEND.md`](docs/phase3d/EDITORIAL_BACKEND.md), [`docs/phase3d/IMPLEMENTATION_PLAN.md`](docs/phase3d/IMPLEMENTATION_PLAN.md)); not complete, not owner-accepted |
| Later phases, actual monthly lessons, production | Not authorised |

The Phase 1, Phase 2 and Phase 2B files say "owner acceptance pending" (and, for Phase 2/2B, "Phase 3 not authorised" or "uncommitted") in their banners. That was their status when they were delivered. They are preserved byte-for-byte as accepted historical artifacts and are not rewritten. Current status is kept in [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) and [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md).

## Start here

1. [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md): source of truth (read completely first)
2. [`CODEX_KICKOFF_PROMPT.md`](CODEX_KICKOFF_PROMPT.md): orchestration rules
3. [`TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md`](TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md): accepted Phase 1 report
4. [`docs/pedagogy/`](docs/pedagogy/README.md): approved curriculum baseline (446 objective records, 213-date calendar per level, 426-slot coverage matrix)
5. [`TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md`](TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md) and [`docs/design/`](docs/design/README.md): Phase 2 design package (accepted 2026-10-26). To view the prototypes locally, run `python3 tools/design/serve.py --port 8765` from the repository root and open http://127.0.0.1:8765/index.html
6. [`TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md`](TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md) (Codex final verdict: PASS WITH BLOCKERS; accepted by the owner 2026-10-26 within its design scope), [`docs/architecture/`](docs/architecture/README.md) and the Phase 2B section of [`docs/design/README.md`](docs/design/README.md): family accounts, Superadmin and PWA design. To view: `python3 tools/design2b/serve.py --port 8766 --expires-in 7200`, then http://127.0.0.1:8766/phase2b/index.html
7. [`docs/phase3a/`](docs/phase3a/README.md): the Phase 3A local application (runbook, dependencies, security model, database) and [`TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md`](TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md) (Codex final local verdict PASS WITH BLOCKERS; not owner-accepted). Start it with `node scripts/setup-env.mjs` then `docker compose up -d --build`, and open http://localhost:3000

## Continuity ledgers

| File | Purpose |
|---|---|
| [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) | Phase acceptance ledger |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Owner decisions |
| [`docs/RISKS.md`](docs/RISKS.md) | Open risks and unknowns |
| [`docs/CURRICULUM_SOURCES.md`](docs/CURRICULUM_SOURCES.md) | Official sources and pinned hashes (links to the full register) |
| [`docs/preservation/BASELINE_PRESERVATION.md`](docs/preservation/BASELINE_PRESERVATION.md) | How the accepted baseline was verified and versioned |
| [`docs/preservation/PHASE2_2B_ACCEPTED_BASELINE.md`](docs/preservation/PHASE2_2B_ACCEPTED_BASELINE.md) | Phase 2/2B preservation: committed evidence selection, local archive, restore commands |

## Verify the approved baseline

Python 3 only, no dependencies. Details: [`tools/pedagogy/README.md`](tools/pedagogy/README.md).

```sh
python3 tools/pedagogy/pedagogy.py check                        # read-only: hashes + both validators
python3 tools/pedagogy/pedagogy.py regenerate --out /tmp/teka-regen   # isolated regeneration + byte comparison
python3 tools/pedagogy/pedagogy.py sources status               # official source-PDF cache (git-ignored)
```

## Rules that apply to every contributor

- Claude Code CLI uses only the owner's Claude Max subscription; no Anthropic API, API keys or paid fallback.
- Codex supervises and reviews and is the only illustration generator. The owner alone accepts phases and monthly lesson packages.
- No children's names, photos, birthdates, progress data or credentials in this repository.
- Never force-push or rewrite published history. Production operations need separate, explicit owner approval.
