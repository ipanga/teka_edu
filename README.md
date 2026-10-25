# Teka Edu

French-first, parent-guided supplementary home learning for Petite Section (PS) and Grande Section (GS) in the DRC, 2026-2027. This repository is the from-scratch rebuild. No application code exists yet.

## Current status (2026-10-25)

| Phase | Status |
|---|---|
| 0 - Discovery | Accepted by the owner, 2026-10-25 |
| 1 - Pedagogical blueprint | **Accepted by the owner, 2026-10-25**. Approved educational baseline |
| 2 - Product design and prototypes | Authorised by the owner, 2026-10-25; in progress (first task: this baseline preservation) |
| 3 and later | Not authorised |

The Phase 1 files say "owner acceptance pending" in their banners. That was their status when they were delivered. They are preserved byte-for-byte as accepted historical artifacts and are not rewritten. Current status is kept in [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) and [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md).

## Start here

1. [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md): source of truth (read completely first)
2. [`CODEX_KICKOFF_PROMPT.md`](CODEX_KICKOFF_PROMPT.md): orchestration rules
3. [`TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md`](TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md): accepted Phase 1 report
4. [`docs/pedagogy/`](docs/pedagogy/README.md): approved curriculum baseline (446 objective records, 213-date calendar per level, 426-slot coverage matrix)

## Continuity ledgers

| File | Purpose |
|---|---|
| [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) | Phase acceptance ledger |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Owner decisions |
| [`docs/RISKS.md`](docs/RISKS.md) | Open risks and unknowns |
| [`docs/CURRICULUM_SOURCES.md`](docs/CURRICULUM_SOURCES.md) | Official sources and pinned hashes (links to the full register) |
| [`docs/preservation/BASELINE_PRESERVATION.md`](docs/preservation/BASELINE_PRESERVATION.md) | How the accepted baseline was verified and versioned |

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
