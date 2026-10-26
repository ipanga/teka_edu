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
| 4 | Phase 1 check `scope.no_app_git_or_dependencies` (workspace not Git-initialised, documentation-only root) replaced by `scope.pedagogy_baseline_documentation_only` (pedagogy folder holds only `.md/.json/.csv`; no application scaffold markers at the root; the root condition was later removed by #6) | The Phase 1 "no Git" condition no longer applies once the owner authorised version control. Update this check when an authorised phase adds an application |
| 5 | Output written to `TEKA_REVIEW_OUT` (refused inside `docs/`) instead of the temp folder; exit code 1 when a check fails | Never overwrite the accepted evidence |

## Scope adaptation made by Claude Code (2026-10-26, Phase 3A)

Made by Claude Code under a Codex decision, within the owner's Phase 3A authorisation of the real application. This is a routine tool correction, not a pedagogy-content change and not an owner approval gate.

| # | Change | Why |
|---|---|---|
| 6 | `scope.pedagogy_baseline_documentation_only`: the root condition "no application scaffold markers at the project root" (`package.json`, `node_modules`, `pubspec.yaml`, `src`, `app`, `Dockerfile`, `docker-compose.yml`) was removed. The check still requires the pedagogy folder to be non-empty and to hold only `.md/.json/.csv` files. Check name unchanged, so the driver mapping in `../pedagogy.py` (`ADAPTED_CHECKS`) is unchanged | Adaptation #4 anticipated this update: the owner authorised the Phase 3A application, which adds those markers at the root, so the condition had become obsolete (risk R32) |

Every original educational criterion and hard-coded expected value, the pinned source-PDF hashes, the Codex fixtures, the accepted `docs/pedagogy/` data and `CODEX_INDEPENDENT_REVIEW.json` are unchanged; nothing was regenerated. The historical Phase 1 reports remain as they were. The previous tool version is preserved in Git at baseline `3382cca`.

Run it through `python3 tools/pedagogy/pedagogy.py check` (accepted baseline) or `regenerate --out DIR` (regenerated copy). The driver compares each check with the accepted run: all non-adapted checks match in pass value and detail.
