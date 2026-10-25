# Codex independent checker - attribution and adaptations

`independent_review.py` was **authored by Codex** (independent supervisor) during Phase 1. It uses only the Python standard library and imports none of the Claude-authored generator or self-validator modules in `../generator/`. Claude Code did not write its checks.

- Original location: `/private/tmp/teka-phase1-audit/independent_review.py` (temporary, not preserved)
- Original SHA-256: `ba797f5bf68d13ed649b8861ba083dc3b9a0b4b4dc7e5b5ed50a0c6e994b92f7` (the hash recorded in `docs/pedagogy/CODEX_INDEPENDENT_REVIEW_PROVENANCE.md`)
- Accepted output: `docs/pedagogy/CODEX_INDEPENDENT_REVIEW.json` (35/35)

## Adaptations made by Claude Code for the versioned project (2026-10-25, baseline preservation task)

Only paths, the output target, a phase-scope check and the missing-cache behaviour changed. Every educational criterion (calendar, inventory, pages, graph, coverage, EVAR, context limits) and every hard-coded expected value is unchanged.

| # | Change | Why |
|---|---|---|
| 1 | Project root derived from the file location; data folder from `TEKA_PEDAGOGY_DATA` (default `docs/pedagogy`) | Remove absolute `/Users/Apple/...` paths |
| 2 | Codex fixtures (`codex-independent-row-counts.json`, `codex-expected-source-pages.json`) read from `../fixtures/` (byte-identical copies) | Remove `/private/tmp` dependency |
| 3 | Source PDFs read from the git-ignored cache `../source-cache/` (`TEKA_SOURCE_CACHE`) under their original file names; if any is missing, `references.pinned_official_pdf_hashes` is recorded as **skipped** (`pass: null`) instead of passing or crashing, and `summary.checks_skipped` lists it | A clean checkout has no PDFs; skipping must be visible, never a false pass. Pinned hashes unchanged |
| 4 | Phase 1 check `scope.no_app_git_or_dependencies` (workspace not Git-initialised, documentation-only root) replaced by `scope.pedagogy_baseline_documentation_only` (pedagogy folder holds only `.md/.json/.csv`; no application scaffold markers at the root) | The Phase 1 "no Git" condition no longer applies once the owner authorised version control. Update this check when an authorised phase adds an application |
| 5 | Output written to `TEKA_REVIEW_OUT` (refused inside `docs/`) instead of the temp folder; exit code 1 when a check fails | Never overwrite the accepted evidence |

Run it through `python3 tools/pedagogy/pedagogy.py check` (accepted baseline) or `regenerate --out DIR` (regenerated copy). The driver compares each check with the accepted run: all non-adapted checks match in pass value and detail.
