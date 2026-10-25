# Teka Edu - Source Register (Phase 1 pedagogical blueprint)

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** Prepared 2026-10-25 by the Claude Code CLI documentation agent under Codex supervision. Facts marked "not re-verified in Phase 1" are taken from the supervisor's instruction or from `PROJECT_CONTEXT.md` and must not be presented as freshly audited.

## 1. Source identifiers used in the data

| Source id | Document | Issuer / date | Applicability to Teka |
|---|---|---|---|
| `SRC-CUR-2026` | *Programme d'enseignement - École maternelle* (consolidated: "D'après le BO n°41 du 31 octobre 2024 et le BO n°19 du 7 mai 2026") | French Ministry of National Education, published on Éduscol | **Binding pedagogical baseline** for the six learning domains, PS (before 4) and GS (from 5) age bands, for 2026-2027. Teka applies it as a *supplementary home adaptation*, not as a school. |
| `SRC-EVAR-2025` | *Programme d'éducation à la vie affective et relationnelle à l'école maternelle* | French Ministry, "Février 2025", education.gouv.fr | **Separate EVAR programme** added to the six domains (the curriculum preamble says so, `SRC-CUR-2026` PDF p.6 / printed p.5). Teka uses only the three maternelle age bands (PDF pp.10-15). |

## 2. Pinned files

| Source | Official URL | Local copy used | SHA-256 | Pages |
|---|---|---|---|---|
| `SRC-CUR-2026` PDF | https://eduscol.education.gouv.fr/sites/default/files/document/programme-cycle-1-consolide-127565.pdf | `/private/tmp/teka-phase0-discovery/fr-curriculum-2026.pdf` (copied during Phase 0) | `15f244ef5937eaead0a4eb85cb11fceb34cb8a0ac0453ec0a6df5b12006bee8a` | 63 PDF pages (parsed page tree) |
| `SRC-CUR-2026` text | (derived) | `/private/tmp/teka-phase1-audit/curriculum.txt` | `a83c7e1d0cad6a848095b8f8dd17df964bc6b4631981c6176c06e807e98f2c2d` | 63 page blocks |
| `SRC-EVAR-2025` PDF | https://www.education.gouv.fr/sites/default/files/document/Programme%20d%E2%80%99%C3%A9ducation%20%C3%A0%20la%20vie%20affective%20et%20relationnelle%20%C3%A0%20l%E2%80%99%C3%A9cole%20maternelle-405258.pdf - **verified by Codex** on 2026-10-25 (Codex followed the official Eduscol cycle-1 EVAR link, opened this Ministry PDF and downloaded these bytes; recorded from the Codex receipt, not re-fetched by the documentation agent; same value in `sources.SRC-EVAR-2025.url` of `competencies.json`). Context page: https://eduscol.education.gouv.fr/4341/enseigner-au-cycle-1 | `/private/tmp/teka-phase1-audit/evar.pdf` | `7090b6e2cba1009b063a8bac2ab390f63cfc55aa38256b21e3024e897dba9a97` | 16 PDF pages |
| `SRC-EVAR-2025` text | (derived) | `/private/tmp/teka-phase1-audit/evar.txt` | `026bac3aa27eca73ea54dfc66cc2e2b8e163882893009fe876a0d8dadc94a820` | 16 page blocks |
| RDC 2026-2027 school calendar | https://edu-nc.gouv.cd/calendrier-scolaire | `/private/tmp/teka-phase0-discovery/drc-calendar-2026-2027.pdf` | `5c4572fa4f204f3fee336bafdc98a7c701d11a9f887effe8670f3662e7367ccd` | Scanned; pages 2, 3 and 6 visually verified **by Codex in Phase 0** (not re-inspected in Phase 1) |
| RDC Ordinance no. 23-042 of 30 March 2023 (legal holidays) | https://natlex.ilo.org/dyn/natlex2/natlex2/files/download/118102/COD-118102.pdf | No local copy in Phase 1 | - | Rule set taken from `PROJECT_CONTEXT.md` and the supervisor instruction (not re-read in Phase 1) |

Other official references recorded in `PROJECT_CONTEXT.md` and not re-fetched in Phase 1: BO n°19 of 7 May 2026 (https://www.education.gouv.fr/bo/2026/Hebdo19/MENE2608627A); Ministry overview page (https://www.education.gouv.fr/programmes-l-ecole-maternelle-4193).

Document dates above come from the documents' own cover text (the EVAR PDF's embedded document information also gives creation 2025-02-05 and modification 2025-02-06, consistent with "Février 2025"). PDF metadata tools were not needed for any citation; this is not an open approval item.

## 3. Page conventions (mandatory for every citation)

- **Curriculum (`SRC-CUR-2026`)**: `source_pdf_page` is the 1-based PDF page. The printed folio is **PDF page - 1** (the cover is PDF p.1 and carries no folio; the table of contents is PDF p.2 = printed p.1). PDF p.52 (printed 51) is blank. Records give both: e.g. "PDF p.38 / printed p.37". Pages are per record: where a band table continues onto the next page, rows on the next page cite that page; where an objective's own text crosses a page break, the record carries an explicit span (`source_pdf_page` .. `source_pdf_page_end`, e.g. "PDF pp.17-18 / printed pp.16-17" for `TK-GS-LNG-SUP-02` and "PDF pp.62-63 / printed pp.61-62" for `TK-GS-VIV-OBJ-03`). Starting pages of the 415 principal-programme records (all except EVAR and the two terminal DIV rows, PDF p.16) agree with the Codex reviewer page mapping after correction of 33 continuation-page citations.
- **EVAR (`SRC-EVAR-2025`)**: citations use **PDF page numbers only** ("EVAR PDF p.10"); `source_printed_page` is `null` in `competencies.json`.
- Anchors also give the section path, the age band and the objective row position ("objective row 3 of 9"; EVAR: "notion/compétence 2 of 4").

## 4. How the source text was read and attributed

1. Both extracted texts were read completely (curriculum: all 63 page blocks; EVAR: all 16 page blocks), not sampled.
2. The two-column tables ("Objectifs d'apprentissage" | "Exemples de réussite") are interleaved in plain-text extraction. Column membership was therefore checked from the PDF itself: a small read-only script (stored only under `/private/tmp/teka-phase1-audit/tools`) decompressed the page content streams, decoded text with each font's ToUnicode map and read the x-coordinate of each text run. Objective bullets begin at x ~ 39 pt; examples at x ~ 174 pt (vocabulary and syntax tables) or x ~ 300 pt (other tables). This changed several naive readings (listed in `SOURCE_OBJECTIVE_INVENTORY.md`).
3. EVAR tables were attributed by their headers ("Notions et compétences" vs "Propositions de démarches et d'activités"); each notion became one record.
4. **Distinctions kept in every record:** `objective_fr` = faithful French paraphrase of a left-column objective; `official_examples_note` = paraphrase of right-column "exemples de réussite" or EVAR "propositions", explicitly *not* objectives; `suggested_activity_types` = Teka proposals, explicitly *not* official and *not* lessons.
5. No source table is copied whole. Objectives are short sentences paraphrased closely (retaining numbers, letters, phonemes and age limits); examples are summarised.

## 5. Calendar and legal rules (as applied; see `calendar_2026_2027.csv`)

| Item | Value used | Basis | Verification status |
|---|---|---|---|
| Academic year bounds | 2026-09-01 (Tue) to 2027-07-02 (Fri) inclusive | RDC Ministry calendar | Verified visually by Codex in Phase 0; not re-inspected in Phase 1 |
| Teaching dates | Every Monday-Friday, except legal public holidays | Owner decision (PROJECT_CONTEXT §3) | Applied and recomputed by `validate.py` (Claude-authored self-validation) |
| Legal holidays (month-day) | 01-01, 01-04, 01-16, 01-17, 04-06, 05-01, 05-17, 06-30, 08-01, 12-25 | Ordinance 23-042 (as recorded in PROJECT_CONTEXT) | Not re-read in Phase 1 |
| Sunday holiday | Observed on the previous day (a Saturday, already excluded); never moved to Monday automatically | Ordinance art. 2 (as recorded) | Applied: 2027-01-17 (Sun) -> 2027-01-16 (Sat, itself a holiday) |
| Ordinary school breaks (Teka continues) | 2026-11-05..07; 2026-12-23..2027-01-09; 2027-02-18..20; 2027-03-22..04-03 | RDC calendar via supervisor instruction | 24 eligible weekdays inside breaks are kept as teaching dates |
| Time zone | Africa/Kinshasa (UTC+1, no DST); dates are local calendar dates. A date convention only: the family's actual city and climate are not known to this blueprint | PROJECT_CONTEXT §3 | - |
| Result | 219 weekdays - 6 weekday holidays = **213 dates per level**, 426 level slots; monthly 22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2 | Computed | `validate.py` self-validation: pass; Codex independently recomputed it (`CODEX_INDEPENDENT_REVIEW.json`) |

Holiday names are intentionally omitted: only the month-day rule was available for verification. Any statutory or exceptional change requires a manual, verified update of the rule set before content is published.

## 6. Applicability limits

- The curriculum is written for schools (class groups, school premises, outings, daily physical education of 30-45 minutes, at least three EVAR sessions per year). Teka is a parent-led supplement of about 45 minutes of flexible engagement per child on eligible weekdays. Teka **does not** claim to deliver the school's hours, official certification or endorsement.
- School/collective-only elements are adapted and labelled (shared rule `SR-COLL`); home-analogue or preparatory observations never count as attainment of the official objective (aquatic objective, meeting artists, class-group elements); unsafe elements (swimming, climbing apparatus, refrigerant mixtures, glass, sharp tools) are replaced or limited (`SR-WATER`, `SR-HEIGHT`, `SR-TOOLS`, `SR-SMALL`).
- Named artworks, songs, tales and recordings cited in official examples are references only; Teka must not reproduce copyrighted texts, images or recordings without a licence (Phase 4 media task).

## 7. Explicitly not used

Historical Teka Edu application code, schemas, worktrees, branches and lesson content were **not** inspected or reused (owner decision: intentional from-scratch rebuild). No commercial textbook was consulted.
