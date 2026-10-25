# Source Objective Inventory - every objective row enumerated

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** Generated from `competencies.json` (schema 1.0.0, 2026-10-25). All `TK-*` identifiers are project-specific Teka Edu identifiers, **not** official French ministry codes. Objective texts are faithful French paraphrases of the source rows; "official examples" are paraphrased right-column examples (not objectives); activity types are Teka proposals (not lessons).

Purpose: expose omissions by counting **every** left-column "Objectifs d'apprentissage" row (curriculum) and every "Notions et compétences" item under each EVAR age-band objective, and mapping each one to exactly one record.

## Method

1. The full extracted texts (`curriculum.txt`, `evar.txt`) were read end to end.
2. Because plain-text extraction interleaves the two table columns, column membership was verified from the PDF content streams: text runs were decoded (ToUnicode maps) and their x-coordinates read. Objectives start at x ~ 39 pt; examples start at x ~ 174 pt (vocabulary/syntax tables) or x ~ 300 pt (other tables). Helper scripts lived only in `/private/tmp/teka-phase1-audit/tools` and are not application code.
3. Each row became one record: before-4 -> PS target; from-5 -> GS target; from-4 -> GS readiness bridge (except the two linguistic-diversity rows, terminal band -> GS target).
4. The Claude-authored self-validator `validate.py` re-checks that each (sub-section, band) has rows 1..N exactly once and that every record's starting page matches the Codex reviewer page mapping (Codex's own independent review is recorded in `CODEX_INDEPENDENT_REVIEW.json`).
5. Source pages are per record: a table that continues across pages is cited as a page range below, and an objective whose own text crosses a page break carries an explicit span (`source_pdf_page` .. `source_pdf_page_end`).

## Column-attribution findings that change a naive reading

- PS articulation: "Commencer à percevoir les distinctions entre des mots proches phonologiquement" is in the **examples** column (1 objective row, not 2).
- Vocabulary tables (all bands): "Comprendre et utiliser les réseaux lexicaux / les mots..." lines are **examples**; objectives are the corpus row and the categorisation row.
- Syntax tables: pronoun and tense lists (il/elle then je; tu, on; nous, vous; tense systems) are **examples**; they are preserved in each record's examples note because they carry the age progression.
- From-4 written-production tables hold 5 "passer de l'oral à l'écrit" objectives and 1 "produire des écrits" objective; from-5 "produire des écrits" holds 6 objectives.
- From-5 letter names include "Distinguer des lettres visuellement proches (b/d, c/e/o, p/q)" as an objective (3 rows).
- "Connaitre le son des lettres" has no before-4 table; "Exprimer un rang ou une position" has no before-4 table; mass is introduced only from four; "S'éveiller à la diversité linguistique" has no from-5 table.

## Counts by domain and band

| Domain | Before 4 (PS targets) | From 4 (GS bridges / terminal targets) | From 5 (GS targets) | Total rows |
|---|---|---|---|---|
| D1 Development and structuring of oral and written language | 27 | 37 | 39 | 103 |
| D2 Acquiring early mathematical tools | 17 | 28 | 35 | 80 |
| D3 Physical activity: act, express, understand | 12 | 12 | 15 | 39 |
| D4 Artistic activity: act, express, understand | 24 | 26 | 26 | 76 |
| D5 Orientation in time and space | 22 | 21 | 29 | 72 |
| D6 Discovering living things, matter and objects | 14 | 15 | 18 | 47 |
| EVAR Affective and relational education (EVAR, separate programme) | 7 | 13 | 9 | 29 |
| **Total** | **123** | **152** | **171** | **446** |

From-4 column: 150 GS readiness bridges + 2 GS terminal targets (linguistic diversity) = 152 rows. From-5 column: 171 rows; GS targets = 171 + 2 = 173.

## Row-level inventory

| Domain | Sub-section (code) | Band | Source page (PDF / printed) | Rows | Record ids |
|---|---|---|---|---|---|
| LNG | Vocabulary (VOC) | A4- | 8 / 7 | 2 | `TK-PS-LNG-VOC-01`, `TK-PS-LNG-VOC-02` |
| LNG | Vocabulary (VOC) | A4+ | 9 / 8 | 2 | `TK-GSB-LNG-VOC-01`, `TK-GSB-LNG-VOC-02` |
| LNG | Vocabulary (VOC) | A5+ | 9 / 8 | 2 | `TK-GS-LNG-VOC-01`, `TK-GS-LNG-VOC-02` |
| LNG | Syntax (SYN) | A4- | 10 / 9 | 3 | `TK-PS-LNG-SYN-01`, `TK-PS-LNG-SYN-02`, `TK-PS-LNG-SYN-03` |
| LNG | Syntax (SYN) | A4+ | 10 / 9 | 3 | `TK-GSB-LNG-SYN-01`, `TK-GSB-LNG-SYN-02`, `TK-GSB-LNG-SYN-03` |
| LNG | Syntax (SYN) | A5+ | 10 / 9 | 3 | `TK-GS-LNG-SYN-01`, `TK-GS-LNG-SYN-02`, `TK-GS-LNG-SYN-03` |
| LNG | Articulation / pronunciation (PRN) | A4- | 11 / 10 | 1 | `TK-PS-LNG-PRN-01` |
| LNG | Articulation / pronunciation (PRN) | A4+ | 11 / 10 | 2 | `TK-GSB-LNG-PRN-01`, `TK-GSB-LNG-PRN-02` |
| LNG | Articulation / pronunciation (PRN) | A5+ | 11 / 10 | 2 | `TK-GS-LNG-PRN-01`, `TK-GS-LNG-PRN-02` |
| LNG | Varied oral discourse (DIS) | A4- | 12 / 11 | 4 | `TK-PS-LNG-DIS-01`, `TK-PS-LNG-DIS-02`, `TK-PS-LNG-DIS-03`, `TK-PS-LNG-DIS-04` |
| LNG | Varied oral discourse (DIS) | A4+ | 12 / 11 | 4 | `TK-GSB-LNG-DIS-01`, `TK-GSB-LNG-DIS-02`, `TK-GSB-LNG-DIS-03`, `TK-GSB-LNG-DIS-04` |
| LNG | Varied oral discourse (DIS) | A5+ | 12 / 11 | 4 | `TK-GS-LNG-DIS-01`, `TK-GS-LNG-DIS-02`, `TK-GS-LNG-DIS-03`, `TK-GS-LNG-DIS-04` |
| LNG | Phonology: listening and discriminating (PHE) | A4- | 13 / 12 | 2 | `TK-PS-LNG-PHE-01`, `TK-PS-LNG-PHE-02` |
| LNG | Phonology: listening and discriminating (PHE) | A4+ | 14 / 13 | 2 | `TK-GSB-LNG-PHE-01`, `TK-GSB-LNG-PHE-02` |
| LNG | Phonology: listening and discriminating (PHE) | A5+ | 14 / 13 | 2 | `TK-GS-LNG-PHE-01`, `TK-GS-LNG-PHE-02` |
| LNG | Phonology: syllables then phonemes (PHM) | A4- | 13 / 12 | 2 | `TK-PS-LNG-PHM-01`, `TK-PS-LNG-PHM-02` |
| LNG | Phonology: syllables then phonemes (PHM) | A4+ | 14 / 13 | 3 | `TK-GSB-LNG-PHM-01`, `TK-GSB-LNG-PHM-02`, `TK-GSB-LNG-PHM-03` |
| LNG | Phonology: syllables then phonemes (PHM) | A5+ | 15 / 14 | 3 | `TK-GS-LNG-PHM-01`, `TK-GS-LNG-PHM-02`, `TK-GS-LNG-PHM-03` |
| LNG | Letter names (LNM) | A4- | 14 / 13 | 1 | `TK-PS-LNG-LNM-01` |
| LNG | Letter names (LNM) | A4+ | 14 / 13 | 2 | `TK-GSB-LNG-LNM-01`, `TK-GSB-LNG-LNM-02` |
| LNG | Letter names (LNM) | A5+ | 15 / 14 | 3 | `TK-GS-LNG-LNM-01`, `TK-GS-LNG-LNM-02`, `TK-GS-LNG-LNM-03` |
| LNG | Letter sounds (LSN) | A4- | - | 0 (no table in source) | - |
| LNG | Letter sounds (LSN) | A4+ | 14 / 13 | 1 | `TK-GSB-LNG-LSN-01` |
| LNG | Letter sounds (LSN) | A5+ | 15 / 14 | 2 | `TK-GS-LNG-LSN-01`, `TK-GS-LNG-LSN-02` |
| LNG | Awareness of linguistic diversity (DIV) | A4- | 16 / 15 | 1 | `TK-PS-LNG-DIV-01` |
| LNG | Awareness of linguistic diversity (DIV) | A4+ | 16 / 15 | 2 | `TK-GS-LNG-DIV-01`, `TK-GS-LNG-DIV-02` |
| LNG | Awareness of linguistic diversity (DIV) | A5+ | - | 0 (no table in source) | - |
| LNG | Written supports and their functions (SUP) | A4- | 17 / 16 | 2 | `TK-PS-LNG-SUP-01`, `TK-PS-LNG-SUP-02` |
| LNG | Written supports and their functions (SUP) | A4+ | 17 / 16 | 3 | `TK-GSB-LNG-SUP-01`, `TK-GSB-LNG-SUP-02`, `TK-GSB-LNG-SUP-03` |
| LNG | Written supports and their functions (SUP) | A5+ | 17-18 / 16-17 | 2 | `TK-GS-LNG-SUP-01`, `TK-GS-LNG-SUP-02` |
| LNG | Understanding texts read aloud (CMP) | A4- | 17 / 16 | 2 | `TK-PS-LNG-CMP-01`, `TK-PS-LNG-CMP-02` |
| LNG | Understanding texts read aloud (CMP) | A4+ | 17 / 16 | 2 | `TK-GSB-LNG-CMP-01`, `TK-GSB-LNG-CMP-02` |
| LNG | Understanding texts read aloud (CMP) | A5+ | 18 / 17 | 4 | `TK-GS-LNG-CMP-01`, `TK-GS-LNG-CMP-02`, `TK-GS-LNG-CMP-03`, `TK-GS-LNG-CMP-04` |
| LNG | Handwriting gesture (GES) | A4- | 18 / 17 | 3 | `TK-PS-LNG-GES-01`, `TK-PS-LNG-GES-02`, `TK-PS-LNG-GES-03` |
| LNG | Handwriting gesture (GES) | A4+ | 19 / 18 | 5 | `TK-GSB-LNG-GES-01`, `TK-GSB-LNG-GES-02`, `TK-GSB-LNG-GES-03`, `TK-GSB-LNG-GES-04`, `TK-GSB-LNG-GES-05` |
| LNG | Handwriting gesture (GES) | A5+ | 19 / 18 | 3 | `TK-GS-LNG-GES-01`, `TK-GS-LNG-GES-02`, `TK-GS-LNG-GES-03` |
| LNG | From speech to writing (ORE) | A4- | 20 / 19 | 2 | `TK-PS-LNG-ORE-01`, `TK-PS-LNG-ORE-02` |
| LNG | From speech to writing (ORE) | A4+ | 20 / 19 | 5 | `TK-GSB-LNG-ORE-01`, `TK-GSB-LNG-ORE-02`, `TK-GSB-LNG-ORE-03`, `TK-GSB-LNG-ORE-04`, `TK-GSB-LNG-ORE-05` |
| LNG | From speech to writing (ORE) | A5+ | 20 / 19 | 3 | `TK-GS-LNG-ORE-01`, `TK-GS-LNG-ORE-02`, `TK-GS-LNG-ORE-03` |
| LNG | Producing first writings (PRE) | A4- | 20 / 19 | 2 | `TK-PS-LNG-PRE-01`, `TK-PS-LNG-PRE-02` |
| LNG | Producing first writings (PRE) | A4+ | 20 / 19 | 1 | `TK-GSB-LNG-PRE-01` |
| LNG | Producing first writings (PRE) | A5+ | 21 / 20 | 6 | `TK-GS-LNG-PRE-01`, `TK-GS-LNG-PRE-02`, `TK-GS-LNG-PRE-03`, `TK-GS-LNG-PRE-04`, `TK-GS-LNG-PRE-05`, `TK-GS-LNG-PRE-06` |
| MTH | Numbers: quantity (cardinal) (QTY) | A4- | 38-39 / 37-38 | 9 | `TK-PS-MTH-QTY-01`, `TK-PS-MTH-QTY-02`, `TK-PS-MTH-QTY-03`, `TK-PS-MTH-QTY-04`, `TK-PS-MTH-QTY-05`, `TK-PS-MTH-QTY-06`, `TK-PS-MTH-QTY-07`, `TK-PS-MTH-QTY-08`, `TK-PS-MTH-QTY-09` |
| MTH | Numbers: quantity (cardinal) (QTY) | A4+ | 39-40 / 38-39 | 11 | `TK-GSB-MTH-QTY-01`, `TK-GSB-MTH-QTY-02`, `TK-GSB-MTH-QTY-03`, `TK-GSB-MTH-QTY-04`, `TK-GSB-MTH-QTY-05`, `TK-GSB-MTH-QTY-06`, `TK-GSB-MTH-QTY-07`, `TK-GSB-MTH-QTY-08`, `TK-GSB-MTH-QTY-09`, `TK-GSB-MTH-QTY-10`, `TK-GSB-MTH-QTY-11` |
| MTH | Numbers: quantity (cardinal) (QTY) | A5+ | 41-42 / 40-41 | 12 | `TK-GS-MTH-QTY-01`, `TK-GS-MTH-QTY-02`, `TK-GS-MTH-QTY-03`, `TK-GS-MTH-QTY-04`, `TK-GS-MTH-QTY-05`, `TK-GS-MTH-QTY-06`, `TK-GS-MTH-QTY-07`, `TK-GS-MTH-QTY-08`, `TK-GS-MTH-QTY-09`, `TK-GS-MTH-QTY-10`, `TK-GS-MTH-QTY-11`, `TK-GS-MTH-QTY-12` |
| MTH | Numbers: rank and position (ordinal) (RNG) | A4- | - | 0 (no table in source) | - |
| MTH | Numbers: rank and position (ordinal) (RNG) | A4+ | 43 / 42 | 3 | `TK-GSB-MTH-RNG-01`, `TK-GSB-MTH-RNG-02`, `TK-GSB-MTH-RNG-03` |
| MTH | Numbers: rank and position (ordinal) (RNG) | A5+ | 43-44 / 42-43 | 4 | `TK-GS-MTH-RNG-01`, `TK-GS-MTH-RNG-02`, `TK-GS-MTH-RNG-03`, `TK-GS-MTH-RNG-04` |
| MTH | Using numbers to solve problems (PRB) | A4- | 45 / 44 | 1 | `TK-PS-MTH-PRB-01` |
| MTH | Using numbers to solve problems (PRB) | A4+ | 45 / 44 | 4 | `TK-GSB-MTH-PRB-01`, `TK-GSB-MTH-PRB-02`, `TK-GSB-MTH-PRB-03`, `TK-GSB-MTH-PRB-04` |
| MTH | Using numbers to solve problems (PRB) | A5+ | 46 / 45 | 6 | `TK-GS-MTH-PRB-01`, `TK-GS-MTH-PRB-02`, `TK-GS-MTH-PRB-03`, `TK-GS-MTH-PRB-04`, `TK-GS-MTH-PRB-05`, `TK-GS-MTH-PRB-06` |
| MTH | Solids and plane shapes (FRM) | A4- | 47-48 / 46-47 | 3 | `TK-PS-MTH-FRM-01`, `TK-PS-MTH-FRM-02`, `TK-PS-MTH-FRM-03` |
| MTH | Solids and plane shapes (FRM) | A4+ | 48 / 47 | 2 | `TK-GSB-MTH-FRM-01`, `TK-GSB-MTH-FRM-02` |
| MTH | Solids and plane shapes (FRM) | A5+ | 48 / 47 | 5 | `TK-GS-MTH-FRM-01`, `TK-GS-MTH-FRM-02`, `TK-GS-MTH-FRM-03`, `TK-GS-MTH-FRM-04`, `TK-GS-MTH-FRM-05` |
| MTH | Measures: length and mass (GRD) | A4- | 49 / 48 | 2 | `TK-PS-MTH-GRD-01`, `TK-PS-MTH-GRD-02` |
| MTH | Measures: length and mass (GRD) | A4+ | 49 / 48 | 4 | `TK-GSB-MTH-GRD-01`, `TK-GSB-MTH-GRD-02`, `TK-GSB-MTH-GRD-03`, `TK-GSB-MTH-GRD-04` |
| MTH | Measures: length and mass (GRD) | A5+ | 49 / 48 | 5 | `TK-GS-MTH-GRD-01`, `TK-GS-MTH-GRD-02`, `TK-GS-MTH-GRD-03`, `TK-GS-MTH-GRD-04`, `TK-GS-MTH-GRD-05` |
| MTH | Organised patterns (MOT) | A4- | 50 / 49 | 2 | `TK-PS-MTH-MOT-01`, `TK-PS-MTH-MOT-02` |
| MTH | Organised patterns (MOT) | A4+ | 51 / 50 | 4 | `TK-GSB-MTH-MOT-01`, `TK-GSB-MTH-MOT-02`, `TK-GSB-MTH-MOT-03`, `TK-GSB-MTH-MOT-04` |
| MTH | Organised patterns (MOT) | A5+ | 51 / 50 | 3 | `TK-GS-MTH-MOT-01`, `TK-GS-MTH-MOT-02`, `TK-GS-MTH-MOT-03` |
| PHY | Moving: handle, run, jump, throw, orient (DEP) | A4- | 23 / 22 | 4 | `TK-PS-PHY-DEP-01`, `TK-PS-PHY-DEP-02`, `TK-PS-PHY-DEP-03`, `TK-PS-PHY-DEP-04` |
| PHY | Moving: handle, run, jump, throw, orient (DEP) | A4+ | 23 / 22 | 4 | `TK-GSB-PHY-DEP-01`, `TK-GSB-PHY-DEP-02`, `TK-GSB-PHY-DEP-03`, `TK-GSB-PHY-DEP-04` |
| PHY | Moving: handle, run, jump, throw, orient (DEP) | A5+ | 23 / 22 | 5 | `TK-GS-PHY-DEP-01`, `TK-GS-PHY-DEP-02`, `TK-GS-PHY-DEP-03`, `TK-GS-PHY-DEP-04`, `TK-GS-PHY-DEP-05` |
| PHY | Building balance (EQU) | A4- | 24 / 23 | 2 | `TK-PS-PHY-EQU-01`, `TK-PS-PHY-EQU-02` |
| PHY | Building balance (EQU) | A4+ | 24 / 23 | 2 | `TK-GSB-PHY-EQU-01`, `TK-GSB-PHY-EQU-02` |
| PHY | Building balance (EQU) | A5+ | 24 / 23 | 3 | `TK-GS-PHY-EQU-01`, `TK-GS-PHY-EQU-02`, `TK-GS-PHY-EQU-03` |
| PHY | Expressing with the body (EXP) | A4- | 25 / 24 | 3 | `TK-PS-PHY-EXP-01`, `TK-PS-PHY-EXP-02`, `TK-PS-PHY-EXP-03` |
| PHY | Expressing with the body (EXP) | A4+ | 25 / 24 | 3 | `TK-GSB-PHY-EXP-01`, `TK-GSB-PHY-EXP-02`, `TK-GSB-PHY-EXP-03` |
| PHY | Expressing with the body (EXP) | A5+ | 25 / 24 | 4 | `TK-GS-PHY-EXP-01`, `TK-GS-PHY-EXP-02`, `TK-GS-PHY-EXP-03`, `TK-GS-PHY-EXP-04` |
| PHY | Cooperating and opposing (COO) | A4- | 26 / 25 | 3 | `TK-PS-PHY-COO-01`, `TK-PS-PHY-COO-02`, `TK-PS-PHY-COO-03` |
| PHY | Cooperating and opposing (COO) | A4+ | 26 / 25 | 3 | `TK-GSB-PHY-COO-01`, `TK-GSB-PHY-COO-02`, `TK-GSB-PHY-COO-03` |
| PHY | Cooperating and opposing (COO) | A5+ | 26 / 25 | 3 | `TK-GS-PHY-COO-01`, `TK-GS-PHY-COO-02`, `TK-GS-PHY-COO-03` |
| ART | Visual arts: drawing (DES) | A4- | 28 / 27 | 2 | `TK-PS-ART-DES-01`, `TK-PS-ART-DES-02` |
| ART | Visual arts: drawing (DES) | A4+ | 28 / 27 | 2 | `TK-GSB-ART-DES-01`, `TK-GSB-ART-DES-02` |
| ART | Visual arts: drawing (DES) | A5+ | 28 / 27 | 4 | `TK-GS-ART-DES-01`, `TK-GS-ART-DES-02`, `TK-GS-ART-DES-03`, `TK-GS-ART-DES-04` |
| ART | Visual arts: artistic graphics (GRA) | A4- | 29 / 28 | 3 | `TK-PS-ART-GRA-01`, `TK-PS-ART-GRA-02`, `TK-PS-ART-GRA-03` |
| ART | Visual arts: artistic graphics (GRA) | A4+ | 29 / 28 | 3 | `TK-GSB-ART-GRA-01`, `TK-GSB-ART-GRA-02`, `TK-GSB-ART-GRA-03` |
| ART | Visual arts: artistic graphics (GRA) | A5+ | 29 / 28 | 3 | `TK-GS-ART-GRA-01`, `TK-GS-ART-GRA-02`, `TK-GS-ART-GRA-03` |
| ART | Visual arts: flat and 3D compositions (VOL) | A4- | 30 / 29 | 4 | `TK-PS-ART-VOL-01`, `TK-PS-ART-VOL-02`, `TK-PS-ART-VOL-03`, `TK-PS-ART-VOL-04` |
| ART | Visual arts: flat and 3D compositions (VOL) | A4+ | 30 / 29 | 3 | `TK-GSB-ART-VOL-01`, `TK-GSB-ART-VOL-02`, `TK-GSB-ART-VOL-03` |
| ART | Visual arts: flat and 3D compositions (VOL) | A5+ | 30 / 29 | 2 | `TK-GS-ART-VOL-01`, `TK-GS-ART-VOL-02` |
| ART | Visual arts: observing and transforming images (IMG) | A4- | 31 / 30 | 2 | `TK-PS-ART-IMG-01`, `TK-PS-ART-IMG-02` |
| ART | Visual arts: observing and transforming images (IMG) | A4+ | 31 / 30 | 3 | `TK-GSB-ART-IMG-01`, `TK-GSB-ART-IMG-02`, `TK-GSB-ART-IMG-03` |
| ART | Visual arts: observing and transforming images (IMG) | A5+ | 31 / 30 | 2 | `TK-GS-ART-IMG-01`, `TK-GS-ART-IMG-02` |
| ART | Sound: voice, rhymes and songs (VOX) | A4- | 32 / 31 | 3 | `TK-PS-ART-VOX-01`, `TK-PS-ART-VOX-02`, `TK-PS-ART-VOX-03` |
| ART | Sound: voice, rhymes and songs (VOX) | A4+ | 32 / 31 | 3 | `TK-GSB-ART-VOX-01`, `TK-GSB-ART-VOX-02`, `TK-GSB-ART-VOX-03` |
| ART | Sound: voice, rhymes and songs (VOX) | A5+ | 32 / 31 | 3 | `TK-GS-ART-VOX-01`, `TK-GS-ART-VOX-02`, `TK-GS-ART-VOX-03` |
| ART | Sound: instruments and body sounds (INS) | A4- | 32-33 / 31-32 | 3 | `TK-PS-ART-INS-01`, `TK-PS-ART-INS-02`, `TK-PS-ART-INS-03` |
| ART | Sound: instruments and body sounds (INS) | A4+ | 33 / 32 | 3 | `TK-GSB-ART-INS-01`, `TK-GSB-ART-INS-02`, `TK-GSB-ART-INS-03` |
| ART | Sound: instruments and body sounds (INS) | A5+ | 33 / 32 | 3 | `TK-GS-ART-INS-01`, `TK-GS-ART-INS-02`, `TK-GS-ART-INS-03` |
| ART | Sound: refining listening (ECO) | A4- | 33 / 32 | 2 | `TK-PS-ART-ECO-01`, `TK-PS-ART-ECO-02` |
| ART | Sound: refining listening (ECO) | A4+ | 33 / 32 | 3 | `TK-GSB-ART-ECO-01`, `TK-GSB-ART-ECO-02`, `TK-GSB-ART-ECO-03` |
| ART | Sound: refining listening (ECO) | A5+ | 34 / 33 | 3 | `TK-GS-ART-ECO-01`, `TK-GS-ART-ECO-02`, `TK-GS-ART-ECO-03` |
| ART | Live performance: practising (PRA) | A4- | 34 / 33 | 3 | `TK-PS-ART-PRA-01`, `TK-PS-ART-PRA-02`, `TK-PS-ART-PRA-03` |
| ART | Live performance: practising (PRA) | A4+ | 34 / 33 | 3 | `TK-GSB-ART-PRA-01`, `TK-GSB-ART-PRA-02`, `TK-GSB-ART-PRA-03` |
| ART | Live performance: practising (PRA) | A5+ | 35 / 34 | 3 | `TK-GS-ART-PRA-01`, `TK-GS-ART-PRA-02`, `TK-GS-ART-PRA-03` |
| ART | Live performance: being a spectator (SPE) | A4- | 35 / 34 | 2 | `TK-PS-ART-SPE-01`, `TK-PS-ART-SPE-02` |
| ART | Live performance: being a spectator (SPE) | A4+ | 35 / 34 | 3 | `TK-GSB-ART-SPE-01`, `TK-GSB-ART-SPE-02`, `TK-GSB-ART-SPE-03` |
| ART | Live performance: being a spectator (SPE) | A5+ | 35 / 34 | 3 | `TK-GS-ART-SPE-01`, `TK-GS-ART-SPE-02`, `TK-GS-ART-SPE-03` |
| TSP | Time: first time markers (TRP) | A4- | 53 / 52 | 4 | `TK-PS-TSP-TRP-01`, `TK-PS-TSP-TRP-02`, `TK-PS-TSP-TRP-03`, `TK-PS-TSP-TRP-04` |
| TSP | Time: first time markers (TRP) | A4+ | 53-54 / 52-53 | 5 | `TK-GSB-TSP-TRP-01`, `TK-GSB-TSP-TRP-02`, `TK-GSB-TSP-TRP-03`, `TK-GSB-TSP-TRP-04`, `TK-GSB-TSP-TRP-05` |
| TSP | Time: first time markers (TRP) | A5+ | 54 / 53 | 6 | `TK-GS-TSP-TRP-01`, `TK-GS-TSP-TRP-02`, `TK-GS-TSP-TRP-03`, `TK-GS-TSP-TRP-04`, `TK-GS-TSP-TRP-05`, `TK-GS-TSP-TRP-06` |
| TSP | Time: chronology (CHR) | A4- | 54 / 53 | 5 | `TK-PS-TSP-CHR-01`, `TK-PS-TSP-CHR-02`, `TK-PS-TSP-CHR-03`, `TK-PS-TSP-CHR-04`, `TK-PS-TSP-CHR-05` |
| TSP | Time: chronology (CHR) | A4+ | 54 / 53 | 2 | `TK-GSB-TSP-CHR-01`, `TK-GSB-TSP-CHR-02` |
| TSP | Time: chronology (CHR) | A5+ | 54-55 / 53-54 | 4 | `TK-GS-TSP-CHR-01`, `TK-GS-TSP-CHR-02`, `TK-GS-TSP-CHR-03`, `TK-GS-TSP-CHR-04` |
| TSP | Time: duration (DUR) | A4- | 55 / 54 | 3 | `TK-PS-TSP-DUR-01`, `TK-PS-TSP-DUR-02`, `TK-PS-TSP-DUR-03` |
| TSP | Time: duration (DUR) | A4+ | 55 / 54 | 2 | `TK-GSB-TSP-DUR-01`, `TK-GSB-TSP-DUR-02` |
| TSP | Time: duration (DUR) | A5+ | 55 / 54 | 3 | `TK-GS-TSP-DUR-01`, `TK-GS-TSP-DUR-02`, `TK-GS-TSP-DUR-03` |
| TSP | Space: experiencing space (EXS) | A4- | 56 / 55 | 7 | `TK-PS-TSP-EXS-01`, `TK-PS-TSP-EXS-02`, `TK-PS-TSP-EXS-03`, `TK-PS-TSP-EXS-04`, `TK-PS-TSP-EXS-05`, `TK-PS-TSP-EXS-06`, `TK-PS-TSP-EXS-07` |
| TSP | Space: experiencing space (EXS) | A4+ | 56 / 55 | 6 | `TK-GSB-TSP-EXS-01`, `TK-GSB-TSP-EXS-02`, `TK-GSB-TSP-EXS-03`, `TK-GSB-TSP-EXS-04`, `TK-GSB-TSP-EXS-05`, `TK-GSB-TSP-EXS-06` |
| TSP | Space: experiencing space (EXS) | A5+ | 57 / 56 | 7 | `TK-GS-TSP-EXS-01`, `TK-GS-TSP-EXS-02`, `TK-GS-TSP-EXS-03`, `TK-GS-TSP-EXS-04`, `TK-GS-TSP-EXS-05`, `TK-GS-TSP-EXS-06`, `TK-GS-TSP-EXS-07` |
| TSP | Space: representing space (REP) | A4- | 57 / 56 | 2 | `TK-PS-TSP-REP-01`, `TK-PS-TSP-REP-02` |
| TSP | Space: representing space (REP) | A4+ | 57 / 56 | 4 | `TK-GSB-TSP-REP-01`, `TK-GSB-TSP-REP-02`, `TK-GSB-TSP-REP-03`, `TK-GSB-TSP-REP-04` |
| TSP | Space: representing space (REP) | A5+ | 58 / 57 | 6 | `TK-GS-TSP-REP-01`, `TK-GS-TSP-REP-02`, `TK-GS-TSP-REP-03`, `TK-GS-TSP-REP-04`, `TK-GS-TSP-REP-05`, `TK-GS-TSP-REP-06` |
| TSP | Space: discovering the nearby environment (ENV) | A4- | 58 / 57 | 1 | `TK-PS-TSP-ENV-01` |
| TSP | Space: discovering the nearby environment (ENV) | A4+ | 58 / 57 | 2 | `TK-GSB-TSP-ENV-01`, `TK-GSB-TSP-ENV-02` |
| TSP | Space: discovering the nearby environment (ENV) | A5+ | 58 / 57 | 3 | `TK-GS-TSP-ENV-01`, `TK-GS-TSP-ENV-02`, `TK-GS-TSP-ENV-03` |
| VIV | Living things: animals and plants (ANI) | A4- | 60 / 59 | 3 | `TK-PS-VIV-ANI-01`, `TK-PS-VIV-ANI-02`, `TK-PS-VIV-ANI-03` |
| VIV | Living things: animals and plants (ANI) | A4+ | 60 / 59 | 4 | `TK-GSB-VIV-ANI-01`, `TK-GSB-VIV-ANI-02`, `TK-GSB-VIV-ANI-03`, `TK-GSB-VIV-ANI-04` |
| VIV | Living things: animals and plants (ANI) | A5+ | 60 / 59 | 4 | `TK-GS-VIV-ANI-01`, `TK-GS-VIV-ANI-02`, `TK-GS-VIV-ANI-03`, `TK-GS-VIV-ANI-04` |
| VIV | Living things: human body and health (COR) | A4- | 60-61 / 59-60 | 3 | `TK-PS-VIV-COR-01`, `TK-PS-VIV-COR-02`, `TK-PS-VIV-COR-03` |
| VIV | Living things: human body and health (COR) | A4+ | 61 / 60 | 4 | `TK-GSB-VIV-COR-01`, `TK-GSB-VIV-COR-02`, `TK-GSB-VIV-COR-03`, `TK-GSB-VIV-COR-04` |
| VIV | Living things: human body and health (COR) | A5+ | 61 / 60 | 3 | `TK-GS-VIV-COR-01`, `TK-GS-VIV-COR-02`, `TK-GS-VIV-COR-03` |
| VIV | Matter and objects: objects and materials (OBJ) | A4- | 62 / 61 | 4 | `TK-PS-VIV-OBJ-01`, `TK-PS-VIV-OBJ-02`, `TK-PS-VIV-OBJ-03`, `TK-PS-VIV-OBJ-04` |
| VIV | Matter and objects: objects and materials (OBJ) | A4+ | 62 / 61 | 4 | `TK-GSB-VIV-OBJ-01`, `TK-GSB-VIV-OBJ-02`, `TK-GSB-VIV-OBJ-03`, `TK-GSB-VIV-OBJ-04` |
| VIV | Matter and objects: objects and materials (OBJ) | A5+ | 62-63 / 61-62 | 6 | `TK-GS-VIV-OBJ-01`, `TK-GS-VIV-OBJ-02`, `TK-GS-VIV-OBJ-03`, `TK-GS-VIV-OBJ-04`, `TK-GS-VIV-OBJ-05`, `TK-GS-VIV-OBJ-06` |
| VIV | Matter and objects: states of matter and mixtures (MAT) | A4- | 63 / 62 | 4 | `TK-PS-VIV-MAT-01`, `TK-PS-VIV-MAT-02`, `TK-PS-VIV-MAT-03`, `TK-PS-VIV-MAT-04` |
| VIV | Matter and objects: states of matter and mixtures (MAT) | A4+ | 63 / 62 | 3 | `TK-GSB-VIV-MAT-01`, `TK-GSB-VIV-MAT-02`, `TK-GSB-VIV-MAT-03` |
| VIV | Matter and objects: states of matter and mixtures (MAT) | A5+ | 63 / 62 | 5 | `TK-GS-VIV-MAT-01`, `TK-GS-VIV-MAT-02`, `TK-GS-VIV-MAT-03`, `TK-GS-VIV-MAT-04`, `TK-GS-VIV-MAT-05` |
| EVR | EVAR axis 1: knowing oneself, living and growing with one's body (CRP) | A4- | 10 (EVAR PDF) | 4 | `TK-PS-EVR-CRP-01`, `TK-PS-EVR-CRP-02`, `TK-PS-EVR-CRP-03`, `TK-PS-EVR-CRP-04` |
| EVR | EVAR axis 1: knowing oneself, living and growing with one's body (CRP) | A4+ | 12 (EVAR PDF) | 3 | `TK-GSB-EVR-CRP-01`, `TK-GSB-EVR-CRP-02`, `TK-GSB-EVR-CRP-03` |
| EVR | EVAR axis 1: knowing oneself, living and growing with one's body (CRP) | A5+ | 14 (EVAR PDF) | 3 | `TK-GS-EVR-CRP-01`, `TK-GS-EVR-CRP-02`, `TK-GS-EVR-CRP-03` |
| EVR | EVAR axis 2: meeting others and building relationships (REL) | A4- | 11 (EVAR PDF) | 2 | `TK-PS-EVR-REL-01`, `TK-PS-EVR-REL-02` |
| EVR | EVAR axis 2: meeting others and building relationships (REL) | A4+ | 12 (EVAR PDF) | 7 | `TK-GSB-EVR-REL-01`, `TK-GSB-EVR-REL-02`, `TK-GSB-EVR-REL-03`, `TK-GSB-EVR-REL-04`, `TK-GSB-EVR-REL-05`, `TK-GSB-EVR-REL-06`, `TK-GSB-EVR-REL-07` |
| EVR | EVAR axis 2: meeting others and building relationships (REL) | A5+ | 14 (EVAR PDF) | 3 | `TK-GS-EVR-REL-01`, `TK-GS-EVR-REL-02`, `TK-GS-EVR-REL-03` |
| EVR | EVAR axis 3: finding one's place in society, free and responsible (SOC) | A4- | 11 (EVAR PDF) | 1 | `TK-PS-EVR-SOC-01` |
| EVR | EVAR axis 3: finding one's place in society, free and responsible (SOC) | A4+ | 13 (EVAR PDF) | 3 | `TK-GSB-EVR-SOC-01`, `TK-GSB-EVR-SOC-02`, `TK-GSB-EVR-SOC-03` |
| EVR | EVAR axis 3: finding one's place in society, free and responsible (SOC) | A5+ | 15 (EVAR PDF) | 3 | `TK-GS-EVR-SOC-01`, `TK-GS-EVR-SOC-02`, `TK-GS-EVR-SOC-03` |

## Numerical and age requirements preserved (sources: principles and "points de vigilance")

| Requirement (paraphrased) | Source location | Where Teka records it |
|---|---|---|
| Vocabulary is a priority; use of at least 2,500 words by the end of GS (school-wide horizon) | CUR PDF p.7 / printed p.6 | TK-GS-LNG-VOC-01 (horizon, not a promise) |
| Two word corpora per period in PS/MS, three in GS; monthly/per-period check of memorisation | CUR PDF p.8 / printed p.7 | TK-PS-LNG-VOC-01, TK-GS-LNG-VOC-01; ANNUAL_PROGRESSION corpus plan |
| MS and GS memorise one text per week | CUR PDF p.12 / printed p.11 | TK-GS-ART-VOX-03, TK-GSB-LNG-DIS-03 |
| At least five rhymes before 4; at least eight from 4; at least ten from 5 | CUR PDF p.32 / printed p.31 | TK-PS-ART-VOX-03, TK-GSB-ART-VOX-03, TK-GS-ART-VOX-03 |
| At least two heritage musical works from 4; at least three from 5 | CUR PDF p.33-34 / printed p.32-33 | TK-GSB-ART-ECO-03, TK-GS-ART-ECO-03 |
| Daily read-aloud and daily reading-for-pleasure time at school | CUR PDF p.16 / printed p.15 | DAILY_LESSON_SPECIFICATION story slot |
| Before five the adult recasts pronunciation; after five trains by reformulation; 36 phonemes by end of maternelle | CUR PDF p.11 / printed p.10 | PRN records |
| Counting rhyme 1-6 (before 4), 1-12 (from 4), to 30 (from 5) with back from 10 and by twos to 20 | CUR PDF p.39, 40, 42 | QTY rhyme records |
| Quantities: to 3 (voire 4) before 4; to 6 from 4; to 10 (voire au-delà) from 5; numbers below five acquired in order over months | CUR PDF p.37-42 | QTY records |
| Written numerals not before quantity sense; zero not introduced prematurely | CUR PDF p.37-38 | TK-PS-MTH-QTY-08 limits; TK-PS-MTH-QTY-01 limits |
| Rank only from 4 (to 6) and from 5 (to 10) | CUR PDF p.43-44 | RNG records (no PS row) |
| Assemblies: max 4 elements before 4; 5 from 4; solids 5 and plane shapes 8 from 5; no perspective drawings | CUR PDF p.47-48 | FRM records |
| Length ordering max 5 from 5; mass only from 4; three masses from 5 | CUR PDF p.48-49 | GRD records |
| Growing (evolving) patterns only from 5; formal notation not expected | CUR PDF p.50 | MOT records |
| Letter sounds from 4 (some letters) and from 5 (letter-sound values of all letters; the plosives are exempted from this isolated correspondence benchmark only - articulation of p/b, t/d, k/g is a separate from-4 row and transparent words may contain plosives); official writing examples use the simplest links (simple vowels, fricatives s, f, v, z, r, liquid l) | CUR PDF p.14-15, 21 | LSN, PRN, PRE records |
| Cursive introduced in MS or when the child is ready; capitals trained; transparent words only | CUR PDF p.18 | GES, PRE records |
| Dictation to the adult every week from PS | CUR PDF p.19 | ORE records; daily specification |
| Daily physical education of 30-45 minutes at school; 6-8 sessions minimum per activity | CUR PDF p.22 / printed p.21 | Not reproduced at home; LATE_START_CATCH_UP and DAILY_LESSON_SPECIFICATION limits |
| Aquatic discovery targeted before 7 where possible | CUR PDF p.24 / printed p.23 | TK-GS-PHY-EQU-02 (major limitation) |
| Time routines: day before 4, week from 4, year from 5 | CUR PDF p.53 / printed p.52 | TRP records |
| EVAR: at least three specific sessions per year covering all objectives of the band | EVAR PDF p.5, 10, 12, 14 | Three EVAR specific sessions per level in the coverage matrix whose tags together cover every notion of the band (PS 7/7, GS 9/9; crosswalk in `ANNUAL_PROGRESSION_2026_2027.md`) |
