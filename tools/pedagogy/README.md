# Pedagogy tools (Phase 1 baseline)

Deterministic tools that produced and verify the accepted Phase 1 pedagogical baseline in [`docs/pedagogy/`](../../docs/pedagogy/README.md). Documentation helpers only, not application code. Python 3 standard library, no dependencies.

**Safety:** nothing here writes to `docs/`. `check` reads the accepted files and writes validator output to a temporary folder; `regenerate` writes only to an explicit new or empty folder outside `docs/`.

## Commands (run from the project root)

| Command | What it does |
|---|---|
| `python3 tools/pedagogy/pedagogy.py check` | Read-only. (1) accepted files byte-identical to `fixtures/accepted_phase1_baseline.json` and to the Phase 1 report manifest; (2) Claude self-validator `validate.py` on the accepted data (57 checks) and byte comparison of its output with `QA_EVIDENCE_PHASE1.json`; (3) Codex independent checker (35 categories) compared check by check with `CODEX_INDEPENDENT_REVIEW.json` |
| `python3 tools/pedagogy/pedagogy.py check --require-sources` | Same, but a missing source PDF is a failure instead of a reported skip |
| `python3 tools/pedagogy/pedagogy.py regenerate --out DIR` | Runs the full pipeline into `DIR/pedagogy` (intermediates and log in `DIR/work`), compares the 10 generated files byte-for-byte with the accepted baseline, runs the independent checker on the result and writes `DIR/comparison.json` |
| `python3 tools/pedagogy/pedagogy.py sources status` | Shows whether each pinned official PDF is in the cache with the right SHA-256 |
| `python3 tools/pedagogy/pedagogy.py sources seed --from DIR` | Copies already-downloaded PDFs into the cache, only when the SHA-256 matches |
| `python3 tools/pedagogy/pedagogy.py sources fetch` | Downloads the two directly linked PDFs (curriculum, EVAR) from the official URLs and keeps them only if the SHA-256 matches. The RDC calendar has only a page URL: download it manually and `seed` it |

Exit code 0 means PASS. Without the source cache, `check` still passes the data checks but prints that source-PDF hash verification was **skipped**.

## Layout

| Path | Author | Content |
|---|---|---|
| `pedagogy.py` | Claude Code | Driver (check / regenerate / sources) |
| `generator/build.py` | Claude Code | Records, calendar, 426-slot coverage matrix (scheduler, EVAR all-notions additions) -> `competencies.json`, both CSVs |
| `generator/data_ps.py`, `data_gs.py`, `data_gsb.py`, `common.py` | Claude Code | Source-row data (paraphrased objectives) and shared rules |
| `generator/enrich.py`, `enrich_stage.py`, `pages_fix.py` | Claude Code | Enrichment overlays, introduction stages, record-level page corrections and spans (from the Codex page mapping) |
| `generator/cal.py` | Claude Code | 2026-2027 calendar rules (RDC holidays, Sunday->Saturday rule, school breaks) |
| `generator/validate.py` | Claude Code | **Self-validation** (57 checks) -> `QA_EVIDENCE_PHASE1.json` |
| `generator/gen_md.py`, `catchup_tables.py`, `insert_generated.py`, `templates/` | Claude Code | Markdown views, generated tables and narrative head templates |
| `generator/paths.py` | Claude Code | Portable paths; refuses writes inside `docs/` |
| `independent_review/independent_review.py` | **Codex** | Independent checker (35 categories); see [`ADAPTATIONS.md`](independent_review/ADAPTATIONS.md) |
| `fixtures/codex-expected-source-pages.json`, `codex-independent-row-counts.json` | **Codex** | Codex reviewer page mapping (415 records) and independent source-row counts, byte-identical to the Phase 1 files |
| `fixtures/official_sources.json` | Claude Code | Official URLs and pinned SHA-256 of the three source PDFs (EVAR URL from the Codex receipt) |
| `fixtures/accepted_phase1_baseline.json` | Claude Code | Pre-task bytes and SHA-256 of the 19 accepted files |
| `source-cache/` | - | Git-ignored local PDF cache |

Pipeline order: `build.py` -> `validate.py` -> `gen_md.py` -> `catchup_tables.py` -> `insert_generated.py`. Hand-authored files (`README.md`, `SOURCES.md`, `LANGUAGE_TRANSITION.md`, `DAILY_LESSON_SPECIFICATION.md`, `MONTHLY_APPROVAL_PROTOCOL.md`, the Codex review JSON and its provenance note) are copied unchanged into a regeneration folder.

## Notes

- Some output strings still name `/private/tmp/teka-phase1-audit` (the self-validator attribution and the inventory method note). They are kept on purpose: they describe where the helpers lived when the accepted evidence was produced, and changing them would change the accepted bytes. No code reads those paths.
- Not preserved: one-off patch scripts, snapshots, diff/inspect/debug helpers, manifest helpers, session logs, extracted PDF text, the CLI launcher and the full Codex receipt (it holds authentication and infrastructure facts; only the EVAR URL and hash were extracted).
- Changing a curriculum decision means editing the generator inputs, regenerating, reviewing the diff and getting owner approval. Accepted files are never edited in place by these tools.
