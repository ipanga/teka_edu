# Teka Edu

French-first, parent-guided supplementary home learning for Petite Section (PS) and Grande Section (GS) in the DRC, 2026-2027. This repository is the from-scratch rebuild. Since Phase 3A it contains the first local application (Next.js 16, Better Auth, Drizzle, PostgreSQL 17, Docker Compose); it is **local only** and not deployed. Runbook: [`docs/phase3a/README.md`](docs/phase3a/README.md).

## Current status (2026-10-26)

**Phase 3A is accepted by the owner (2026-10-26) within its verified local-development scope** (final head `a6dbcf7`, remote CI run 40265855818 successful; not a production authorisation). **Phase 3B (child profiles, household permissions, RLS, account settings, staff MFA) is authorised and in progress** on `codex/phase3b-family-security` — plan: [`docs/phase3b/IMPLEMENTATION_PLAN.md`](docs/phase3b/IMPLEMENTATION_PLAN.md); batches 3B.1 (children, enrollments, tenant constraints, RLS) and 3B.2 (caregiver invitations, members, per-child grants, multi-household display) independently verified by Codex (internal review, not owner acceptance; evidence: [`docs/phase3b/evidence/INDEX.md`](docs/phase3b/evidence/INDEX.md)); staged for commit review, not yet pushed, no remote CI; 3B.3 (account settings, staff MFA) pending; isolated local stack and commands: [`docs/phase3b/README.md`](docs/phase3b/README.md). Phase 3C, later phases and any production change are not authorised.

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
| 3B - Children, household permissions, RLS, account settings, staff MFA | **Authorised by the owner, 2026-10-26; in progress** (plan approved by Codex with refinements; batches 3B.1 and 3B.2 — invitations, members, per-child grants, multi-household display fix — verified by Codex after corrections; staged, not yet committed or pushed; 3B.3 pending; not accepted) |
| 3C and later | Not authorised |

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
