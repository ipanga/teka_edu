# Teka Edu - Phase 1 Pedagogical Blueprint (docs/pedagogy)

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (NOT approved by the owner).** Phase 0 was accepted by the owner on 2026-10-25. Phase 1 (this blueprint) is authorised. Codex's independent review (Codex-authored checker) passes 35/35 named check categories on the current data, including the strengthened EVAR criterion: the three specific sessions of each level together tag every EVAR notion of the band (PS 7/7, GS 9/9) after the Codex-directed all-notions correction (six touchpoints on four existing session rows). Codex's final pedagogical judgment is PASS; Codex will independently rerun and spot-check the exact delivered bytes. No daily or monthly lesson exists or is authorised by these documents, and Phase 2 is not authorised.

Phase report: [`TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md`](../../TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md) · Project source of truth: [`PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md)

## Where to start

| If you want to... | Read |
|---|---|
| Know which official documents govern the content, and their pinned hashes | [Source register](SOURCES.md) |
| See that every official objective row is counted and mapped | [Source objective inventory](SOURCE_OBJECTIVE_INVENTORY.md) |
| Understand the year plan in plain language | [Annual progression 2026-2027](ANNUAL_PROGRESSION_2026_2027.md) |
| Know what a future daily lesson must contain (and the 45-minute shapes) | [Daily lesson specification](DAILY_LESSON_SPECIFICATION.md) |
| Guide the move from English to French | [Language transition strategy](LANGUAGE_TRANSITION.md) |
| Start later in the year without "debt" | [Late start and catch-up](LATE_START_CATCH_UP.md) |
| Understand how each month is reviewed and accepted | [Monthly approval protocol](MONTHLY_APPROVAL_PROTOCOL.md) |

## All files

| File | Purpose |
|---|---|
| [`SOURCES.md`](SOURCES.md) | Source register: official URLs (including the Codex-verified direct EVAR PDF URL), pinned SHA-256 hashes, page conventions, attribution method, calendar/legal rules and their verification status |
| [`SOURCE_OBJECTIVE_INVENTORY.md`](SOURCE_OBJECTIVE_INVENTORY.md) | Every source objective row counted and mapped to exactly one record (446 rows), source page ranges per table, preserved numerical/age requirements |
| [`PS_COMPETENCY_FRAMEWORK.md`](PS_COMPETENCY_FRAMEWORK.md) | 123 PS target records (every before-4 row, six domains + EVAR) with all fields and schedule |
| [`GS_COMPETENCY_FRAMEWORK.md`](GS_COMPETENCY_FRAMEWORK.md) | 173 GS target records (every from-5 row + 2 terminal from-4 diversity rows, six domains + EVAR) |
| [`GS_READINESS_BRIDGE.md`](GS_READINESS_BRIDGE.md) | 150 GS readiness bridges (all other from-4 rows) - inherited readiness, not an MS programme |
| [`competencies.json`](competencies.json) | Machine-readable records (446), shared rules, source inventory, counts, schedule summaries |
| [`ANNUAL_PROGRESSION_2026_2027.md`](ANNUAL_PROGRESSION_2026_2027.md) | Annual design: Teka pacing windows (proposals, not official school periods), stages, spiral cycle, daily composition rules, corpora, minima, EVAR, generated metrics and tables |
| [`COVERAGE_MATRIX_2026_2027.csv`](COVERAGE_MATRIX_2026_2027.csv) | 426 rows (213 PS + 213 GS): `level,date,month,focus_ids,review_ids,observe_ids,annual_stage,planning_note`; ids pipe-delimited |
| [`calendar_2026_2027.csv`](calendar_2026_2027.csv) | All 305 dates 2026-09-01..2027-07-02 with eligibility, exclusion reasons, holiday rule, school break, Teka window |
| [`LANGUAGE_TRANSITION.md`](LANGUAGE_TRANSITION.md) | English-to-French transition strategy (French-first, selective English support that fades by observation, concept vs French) |
| [`DAILY_LESSON_SPECIFICATION.md`](DAILY_LESSON_SPECIFICATION.md) | Reusable lesson schema and arithmetically consistent nominal 45-minute PS/GS shapes (no actual lesson) |
| [`MONTHLY_APPROVAL_PROTOCOL.md`](MONTHLY_APPROVAL_PROTOCOL.md) | Month-by-month gate: natural-language owner acceptance bound by Codex/system to the presented revision hash; production always separate |
| [`LATE_START_CATCH_UP.md`](LATE_START_CATCH_UP.md) | Late-start policy (owner-chosen entry date; 2026-10-26 worked example), independent status facets, catch-up options, bridge priority bank |
| [`QA_EVIDENCE_PHASE1.json`](QA_EVIDENCE_PHASE1.json) | Output of the **Claude-authored self-validator** `validate.py` (57/57 checks, metrics, documented exceptions, per-target statistics). Not the Codex independent review |
| [`CODEX_INDEPENDENT_REVIEW.json`](CODEX_INDEPENDENT_REVIEW.json) | Byte-identical copy of the output of **Codex's own independent checker** (Codex-authored, standard-library recomputation plus Codex's manual source/narrative review; 35/35 named check categories on the current data) |
| [`CODEX_INDEPENDENT_REVIEW_PROVENANCE.md`](CODEX_INDEPENDENT_REVIEW_PROVENANCE.md) | Separate provenance note: the checker is Codex-authored, it was run by the implementer for finalization, its hashes match the delivered data, and Codex reruns it on the delivered bytes |

## Conventions

- **Identifiers** `TK-PS-<DOM>-<SUB>-<NN>`, `TK-GS-...` (targets) and `TK-GSB-...` (GS readiness bridges) are project-specific; `NN` is the row position in the source band table. They are **not** official ministry codes.
- Domain codes: `LNG` (D1 language), `MTH` (D2 mathematics), `PHY` (D3 physical activity), `ART` (D4 artistic activity), `TSP` (D5 time and space), `VIV` (D6 living things, matter, objects), `EVR` (EVAR, separate programme).
- Age bands: `A4-` before 4 (PS), `A4+` from 4 or once prior learning is observed (bridges), `A5+` from 5 (GS).
- Page citations: curriculum "PDF p.N / printed p.N-1"; an objective whose text continues on the next page is cited as a span ("PDF pp.17-18 / printed pp.16-17"; fields `source_pdf_page` .. `source_pdf_page_end`); EVAR "EVAR PDF p.N" only.
- `objective_fr` = paraphrased source objective; `official_examples_note` = paraphrased official examples (not objectives); `suggested_activity_types` = Teka proposals (not lessons).
- Shared rules `SR-*` (safety, privacy, EVAR safeguards, collective-only adaptations, observation scale) are defined once in `competencies.json` and in each framework file, and cited from records.
- **Source coverage is not attainment:** context-limited objectives (`context_limited: true`, plus `SR-COLL` elements) are traced and prepared at home, but home observations never mark the official objective demonstrated.
- **Planned checkpoints vs spontaneous observations:** the 7-day spacing applies only to the matrix's planned formal checkpoints; parents may record spontaneous observations at any time with their actual dates.

## Counts (self-validated; independently recomputed by Codex)

| | Before 4 | From 4 | From 5 | Total |
|---|---|---|---|---|
| Source objective rows | 123 | 152 | 171 | 446 |
| Records | 123 PS targets | 150 GS bridges + 2 GS targets | 171 GS targets | 446 |

Calendar: 219 weekdays - 6 weekday holidays = 213 dates per level, 426 level slots; monthly 22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2.

## Re-validation

The generator and validator are temporary documentation helpers in `/private/tmp/teka-phase1-audit/tools/gen/` (not application code, may be cleaned up). `validate.py` is **Claude-authored self-validation**: it reads the files in this folder, the holiday rule, the Codex reviewer page mapping and the Codex EVAR URL receipt, recomputes the calendar and checks inventory completeness, page/span/anchor consistency, prerequisites (validity, no cycles, stage and date ordering), coverage (426 unique rows, caps 3/3/2, ≥1 focus, ≥1 revisit, ≥2 observations ≥7 days apart, ≥7-day spacing of planned formal checkpoints), daily French, weekly maths, EVAR sessions (three per level, three axes and every notion of the band), front-loading and guards for the review findings. Its output is `QA_EVIDENCE_PHASE1.json`. Codex's independent review is a separate program that imports none of these helpers; its results are in `CODEX_INDEPENDENT_REVIEW.json`.
