# Baseline preservation (Phase 2, first task)

Date: 2026-10-25 · Performed by Claude Code CLI under Codex supervision · Authorised by the owner (Phase 1 accepted, Phase 2 authorised, initial commit and push explicitly authorised).

This record does not contain its own commit hash. The commit and remote ref are reported in the Codex review artifact and can be read with `git log`.

## 1. Accepted files verified unchanged

Before any change, the 19 accepted files were hashed: `CODEX_KICKOFF_PROMPT.md`, `TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md` and all 17 files in `docs/pedagogy/`. Every entry of the Phase 1 report manifest matched in bytes and SHA-256. That includes `PROJECT_CONTEXT.md` v2.3 (`e476badac2a8c9d9e7a29ca643e5b3cf13f8f241a575f2bba218fa3bf23da6c0`) before it was updated to v2.4. The exact values are frozen in [`tools/pedagogy/fixtures/accepted_phase1_baseline.json`](../../tools/pedagogy/fixtures/accepted_phase1_baseline.json). These 19 files are committed byte-for-byte. Their "owner acceptance pending" banners are historical; see [`../PHASE_STATUS.md`](../PHASE_STATUS.md).

Key hashes: `competencies.json` `4d6d52c4...c557ac` · `COVERAGE_MATRIX_2026_2027.csv` `471dc6be...6bf058` · `calendar_2026_2027.csv` `832fab48...3b6651` · `QA_EVIDENCE_PHASE1.json` `325bf023...4eead` · `CODEX_INDEPENDENT_REVIEW.json` `96df2011...9b74c5` · Phase 1 report `74b64c3e...121d7a`.

## 2. Tooling preserved

The temporary Phase 1 folders were reviewed and only the essential deterministic tools were curated into [`tools/pedagogy/`](../../tools/pedagogy/README.md):
- Claude-authored generator and self-validator: 14 modules, including the new `paths.py`, plus 2 head templates. `cal`, `common`, `data_*`, `enrich*`, `pages_fix` and the templates are byte-identical to the originals. `build`, `validate`, `gen_md`, `catchup_tables` and `insert_generated` changed only in their paths and write targets.
- The Codex-authored independent checker, kept separately and attributed. It was adapted only in paths, output target, one phase-scope check and the missing-cache skip ([`ADAPTATIONS.md`](../../tools/pedagogy/independent_review/ADAPTATIONS.md)).
- Fixtures: the Codex page mapping (415) and the Codex independent row counts, both byte-identical; the official source URLs and hashes; the accepted-baseline hashes.

**Not copied:** 30+ one-off patch, snapshot, diff, inspect, debug and manifest helpers; the snapshot folders; Claude session logs and results; extracted PDF text; the CLI launcher and process policy; the full Codex receipt (only the EVAR URL and hash were extracted, with no authentication or infrastructure facts); the Phase 0 calendar screenshots; the source PDFs (5.8 MB of third-party documents, held in a git-ignored, hash-verified cache instead).

## 3. Verification results

| Command | Result |
|---|---|
| `pedagogy.py check` with an empty source cache (clean checkout) | Baseline 19/19, report manifest 18/18; self-validation **57/57**, output byte-identical to `QA_EVIDENCE_PHASE1.json`; independent **34/35 passed, 0 failed, 1 skipped** (`references.pinned_official_pdf_hashes`, cache missing); RESULT PASS with a visible skip notice |
| `pedagogy.py check --require-sources` with an empty cache | FAIL, as intended: a skip is not a success |
| `pedagogy.py sources seed --from <Phase 0 / Phase 1 local folders>` | 3/3 PDFs copied after SHA-256 verification (no network fetch) |
| `pedagogy.py check --require-sources` | Self **57/57** (byte-identical); independent **35/35**; 34 checks identical to the accepted run in pass value and detail; the adapted scope check passes; audited data hashes equal the accepted ones; PASS |
| `pedagogy.py regenerate --out <scratch>` (two independent runs, separate processes) | **10/10 generated files byte-identical** to the accepted baseline both times; independent checker 35/35 on the regenerated data; PASS |
| Guard tests | `regenerate --out docs/pedagogy/x` refused; a non-empty output folder refused |

Data, calendar, source citations and evidence files regenerated **without any difference**. The only non-substantive difference is in the independent checker: one Phase 1 workspace-scope check (no Git) was replaced for the versioned project. A few output strings still name the temporary Phase 1 helper folder. They were kept on purpose so that the accepted bytes reproduce exactly; no code depends on those paths. `sources fetch` was not exercised, because the local copies made a network fetch unnecessary.

## 4. Repository and commit scope

- Remote `https://github.com/ipanga/teka_edu.git`: verified **PRIVATE** and **empty** (`isEmpty: true`, no refs from `git ls-remote`) before any Git change.
- Initial branch `codex/approved-pedagogy`, one commit, pushed normally with upstream tracking. No force-push, no visibility or settings change, no PR, issue or comment.
- Committed (51 files): the root README, `.gitignore`, `PROJECT_CONTEXT.md` (v2.4), the kickoff prompt, the Phase 1 report, `docs/pedagogy/` (17 files), 5 continuity and preservation docs, and `tools/pedagogy/` (24 files).
- Excluded: `.DS_Store`, `__pycache__`, `tools/pedagogy/source-cache/` (PDFs), and all scratch output (kept outside the repository).
- Before the commit, the staged content was scanned for secret, credential and child-data patterns. No real secrets were found and no child personal data is recorded (see the Codex review artifact for the pattern list and counts).
