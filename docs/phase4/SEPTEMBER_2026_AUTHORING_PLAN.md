# Phase 4 — September 2026 authoring plan (PS + GS, 44 guides)

Status (2026-11-09, task stage41_native02; corrected in task stage41_native03 after Root's review): **plan for Codex
Root review.** Six pilot drafts exist as files and were corrected for Root's pilot findings (CORRECTIONS REQUIRED);
they stay work in progress until Root's re-review and the 44 / 44 validation. 38 of 44 are not authored yet. Nothing is
imported, accepted or published. Author: Claude Code CLI. Root reviews. Only the owner accepts.
**Update (stage41_native04, 2026-11-09):** Root accepted the corrected pilots' semantics; the pinned TypeScript validator
ran for real (6 / 6 valid). All 22 PS guides now exist (25 of 44 files with the 3 GS pilots; 25 valid, 19 GS not
authored) and await Root's review; GS continues after it. Codex's Lili card is integrated (see Media).
**Update (stage41_native05, 2026-11-10):** all 44 drafts exist (the 19 remaining GS written). Root's live findings
M01–M33 (and the PS 09-10 / GS 09-30 follow-ups) are applied and await Root's exact correction-delta review. Pinned validator `--require-complete`: 44 / 44
valid (22 PS + 22 GS, 6 consolidations, pins exact, no issue or warning). A private OFFLINE upload candidate was
assembled with `tools/content/assemble-upload.ts` (an input file only, not a database revision). Root's full
semantic review of the final hashes, rendered / A4 QA and exact-head CI are pending; nothing is imported or approved.
**Update (stage41_native07, 2026-11-10):** Root's final review of the 44 exact versions: 43 semantic PASS pending rendered
QA (ai_supervisory) and one narrow finding, M34 (PS 2026-09-28 `practice`), corrected in that one field and awaiting
Root's delta review. Validator 44 / 44 (byte-identical report); new offline candidate after M34. Rendered review via 5(a)
is PREPARED as three separately gated private steps (read-only rehearsal preflight, rehearsal-only refresh on the
accepted A2 image, guarded render), not executed. Human QA none recorded; owner acceptance PENDING.
**Update (stage41_native08–13, 2026-11-10; drafted for the source commit):** Root read the M34 delta: all 44 semantic
and linguistic PASS (`ai_supervisory`). Root's blocking media finding M35 (a `codex_generated` asset must carry a null
licence under the frozen SQL import rule) is corrected in the spec, the manifest and the two content tools; no lesson
or image changed; new offline candidate `1c7ee101…`. The 5(a) rendered review ran on the synthetic rehearsal only:
three attempts failed closed and are preserved; render4 passed every technical step (180 axe rows 0 violations,
4 372 strings 0 missing, 46 PDFs / 478 A4 pages). Root's visual review is IN PROGRESS; the source exact-head CI is
PENDING. A private UI-upload file for a later genuine import exists (not imported). Human QA none recorded; owner
acceptance PENDING.

## 1. Scope and sources of truth

- **Scope.** September 2026 only: 22 PS + 22 GS guides, on the 22 eligible dates of
  `docs/pedagogy/calendar_2026_2027.csv` (2026-09-01 … 09-30, weekdays, no holiday). The dates are historical and are
  never shifted to today. A child's entry date is never assumed, and there is no forced catch-up.
- **Immutable inputs.** Everything in `docs/pedagogy/` (matrix, calendar, competencies, specification, protocol,
  transition and late-start policies), addendum `TK-PED-ADD-0001` v1 (`teka-lesson-rules/2`) and the accepted
  `lessonContent` contract (`src/shared/contracts/lesson.ts`). No edit of any of them is needed or proposed.
- **Out of scope.** October and later months, owner acceptance, publication, production, Resend, new illustration
  art by Claude, and any database or runtime change in this gate.

## 2. File layout (new `content/` directory)

`content/monthly/2026-09/lessons/<PS|GS>/<YYYY-MM-DD>.json`: one strict `lessonContent` object per file,
`contentOrigin: "canonical"`, no `fixtureNotice`, no reserved marker, an `illustrations` key only for an actual,
hash-checked Codex asset. Assets: `content/monthly/2026-09/assets/` (`originals/` byte-exact Codex output, `web/`
resize-only WebP, `specs/`, `manifest.json`), produced by `tools/content/prepare_monthly_asset.py`. One file per slot keeps the diffs and Root's per-lesson review readable. A later import body
(`importRevisionBody`: lessons + assets, 44 ≤ 64) is assembled from these files at import time, not kept twice:
`tools/content/assemble-upload.ts` (pure; read-only; prints the body on stdout) re-validates the 44 files and the
asset (real-path containment, manifest bytes / dimensions, descriptor, then the accepted server check `checkAsset`
for base64, format and full decode), bindings and limits, then checks a lossless strict `importRevisionBody` round trip.
`prepare_monthly_asset.py` validates every input before any write, stays inside `content/monthly/<month>/assets/`,
refuses symlinks, never replaces different existing bytes, and allows only review-metadata updates of an entry.

## 3. The 44 slots (exact matrix tags; ids without `TK-`; **C** = consolidation session, rules/2)

| Slot | Focus | Review (GSB = readiness check) | Observe | |
|---|---|---|---|---|
| PS 09-01 Tue | PS-LNG-VOC-01 | — | — | |
| PS 09-02 Wed | PS-MTH-QTY-05, PS-LNG-SYN-01 | — | — | |
| PS 09-03 Thu | PS-PHY-DEP-01, PS-MTH-QTY-09, PS-LNG-DIS-01 | — | — | |
| PS 09-04 Fri | PS-MTH-FRM-01, PS-LNG-DIS-04 | — | — | |
| PS 09-07 Mon | PS-ART-DES-01, PS-LNG-PHE-01 | — | — | |
| PS 09-08 Tue | PS-TSP-TRP-01, PS-MTH-MOT-02, PS-LNG-CMP-01 | — | — | |
| PS 09-09 Wed | PS-VIV-COR-01, PS-LNG-GES-01, PS-MTH-QTY-03 | — | — | |
| PS 09-10 Thu | PS-EVR-CRP-03, PS-LNG-DIS-02 | — | — | |
| PS 09-11 Fri | PS-LNG-PHM-02, PS-MTH-QTY-04 | — | — | |
| PS 09-14 Mon | PS-LNG-CMP-02 | PS-MTH-QTY-05, PS-LNG-SYN-01 | — | |
| PS 09-15 Tue | PS-PHY-DEP-02 | PS-PHY-DEP-01, PS-MTH-QTY-09, PS-LNG-VOC-01 | — | |
| PS 09-16 Wed | PS-VIV-COR-03 | PS-LNG-DIS-01, PS-MTH-FRM-01 | — | |
| PS 09-17 Thu | PS-ART-VOL-01 | PS-ART-DES-01, PS-LNG-DIS-04 | — | |
| PS 09-18 Fri | PS-TSP-DUR-01 | PS-TSP-TRP-01, PS-LNG-PHE-01 | — | |
| PS 09-21 Mon | — | PS-VIV-COR-01, PS-MTH-MOT-02, PS-LNG-CMP-01 | — | **C** |
| PS 09-22 Tue | PS-PHY-EQU-01 | PS-EVR-CRP-03, PS-LNG-DIS-02 | — | |
| PS 09-23 Wed | — | PS-LNG-GES-01, PS-MTH-QTY-03 | — | **C** |
| PS 09-24 Thu | PS-ART-VOX-01 | PS-LNG-PHM-02, PS-MTH-QTY-04 | — | |
| PS 09-25 Fri | PS-TSP-DUR-02 | PS-PHY-DEP-02, PS-LNG-CMP-02 | — | |
| PS 09-28 Mon | — | PS-VIV-COR-03, PS-LNG-DIS-01, PS-MTH-QTY-09 | — | **C** |
| PS 09-29 Tue | PS-PHY-EXP-01 | PS-ART-VOL-01, PS-LNG-DIS-04 | — | |
| PS 09-30 Wed | — | PS-TSP-DUR-01, PS-LNG-PHE-01, PS-MTH-MOT-02 | — | **C** |
| GS 09-01 Tue | — | GSB-LNG-VOC-02, GSB-MTH-QTY-04 | — | **C** |
| GS 09-02 Wed | — | GSB-LNG-VOC-01, GSB-LNG-GES-03, GSB-LNG-GES-01 | — | **C** |
| GS 09-03 Thu | GS-LNG-VOC-01 | GSB-MTH-QTY-01, GSB-LNG-SYN-01, GSB-LNG-CMP-01 | — | |
| GS 09-04 Fri | GS-MTH-QTY-01, GS-LNG-SYN-01 | GSB-MTH-QTY-02, GSB-LNG-DIS-02, GSB-LNG-LNM-01 | — | |
| GS 09-07 Mon | GS-MTH-QTY-02, GS-LNG-DIS-01 | GSB-PHY-DEP-01, GSB-MTH-QTY-03, GSB-LNG-DIS-04 | — | |
| GS 09-08 Tue | GS-PHY-DEP-01, GS-MTH-QTY-03, GS-LNG-DIS-03 | GSB-VIV-ANI-03, GSB-LNG-PHE-01, GSB-LNG-PHM-02 | — | |
| GS 09-09 Wed | GS-VIV-ANI-01, GS-LNG-PHE-01 | GSB-ART-DES-02, GSB-MTH-QTY-09, GSB-MTH-QTY-11 | — | |
| GS 09-10 Thu | GS-ART-DES-01, GS-MTH-QTY-10, GS-LNG-PHM-01 | GSB-TSP-TRP-02, GSB-TSP-TRP-03, GSB-TSP-TRP-01 | — | |
| GS 09-11 Fri | GS-TSP-TRP-01, GS-MTH-QTY-12, GS-LNG-LNM-01 | GSB-EVR-REL-03, GSB-MTH-RNG-01, GSB-LNG-DIS-03 | — | |
| GS 09-14 Mon | GS-LNG-DIV-01 | GS-LNG-VOC-01, GSB-EVR-CRP-03, GSB-EVR-REL-02 | — | |
| GS 09-15 Tue | GS-EVR-CRP-01, GS-MTH-RNG-01, GS-LNG-CMP-01 | GS-MTH-QTY-01, GS-LNG-DIS-01, GSB-LNG-GES-02 | — | |
| GS 09-16 Wed | GS-LNG-GES-01 | GS-LNG-SYN-01, GS-MTH-QTY-02, GSB-PHY-DEP-02 | — | |
| GS 09-17 Thu | GS-PHY-DEP-02, GS-LNG-PHE-01 | GS-PHY-DEP-01, GSB-TSP-CHR-02, GSB-TSP-CHR-01 | — | |
| GS 09-18 Fri | GS-TSP-CHR-01, GS-MTH-QTY-12, GS-LNG-PHM-01 | GS-VIV-ANI-01, GSB-ART-GRA-03, GSB-ART-GRA-02 | — | |
| GS 09-21 Mon | GS-ART-GRA-01, GS-LNG-LNM-01 | GS-ART-DES-01, GS-MTH-QTY-03, GSB-PHY-EQU-01 | — | |
| GS 09-22 Tue | GS-PHY-EQU-01 | GS-TSP-TRP-01, GSB-VIV-ANI-01, GS-LNG-DIS-03 | — | |
| GS 09-23 Wed | GS-VIV-ANI-02 | GSB-ART-VOX-01, GSB-ART-VOX-02, GS-MTH-QTY-10 | GS-LNG-DIS-01 | |
| GS 09-24 Thu | GS-ART-VOX-01 | GS-EVR-CRP-01, GSB-TSP-DUR-01, GSB-VIV-COR-01 | GS-LNG-VOC-01 | |
| GS 09-25 Fri | GS-TSP-DUR-01, GS-VIV-COR-01 | GS-LNG-PHE-01, GS-MTH-QTY-12, GS-LNG-DIV-01 | — | |
| GS 09-28 Mon | — | GS-PHY-DEP-02, GSB-PHY-EQU-02, GS-LNG-PHM-01 | GS-MTH-QTY-02 | |
| GS 09-29 Tue | GS-PHY-EQU-03, GS-LNG-CMP-01 | GS-TSP-CHR-01, GSB-VIV-OBJ-02, GS-MTH-RNG-01 | — | |
| GS 09-30 Wed | GS-VIV-OBJ-06 | GS-ART-GRA-01, GSB-ART-VOX-03, GS-LNG-LNM-01 | — | |

Totals: PS 29 focus + 30 review tags; GS 36 focus + 22 review + 43 readiness checks + 3 observe. GS 09-28 is
**not** a consolidation session (it has an observe tag). Pilots: PS 09-01, 09-09, 09-21; GS 09-01, 09-03, 09-15.
This table is a human-readable copy. The binding check is mechanical: the validator recomputes every slot's trusted
tags from the pinned accepted sources and compares each file with them; the frozen matrix is never edited.

## 4. Writing rules applied to every guide

- **Shape.** About 45 nominal minutes, flexible (validator range 40–45). PS: two 3–4 min micro-blocks, one child-led
  play of 8–14 min, a 3–4 min story; ALL adult guidance, rituals and story included, totals 10–15 min, with play,
  movement and rest in between. GS: three blocks of 7–10 min (≤ 28 min), an optional Block 4 only if it replaces time,
  plus a ritual, movement, transitions and a story / closing.
- **Running order in the parent's prose.** The page lists activities and segments separately, so every guide states
  the interleaved order in words: a « Déroulé » preparation step, and the first or last step of each activity says what
  comes before or after it. PS: opening ritual → micro-block 1 → free play → movement → micro-block 2 → play / creation
  → rest → story → closing ritual (specification §2). GS: opening ritual → Block 1 → movement → Block 2 → water /
  transition → Block 3 → story / closing; a pause always sits between two main blocks.
- **Child-led means child-led.** In PS free play and play / creation the adult gives no instruction and asks no series
  of questions: only an occasional short comment on what the child does, and at most one optional idea if the child
  asks for one. Dialogue lines there are written as responses to the child's own actions. Brief adult modelling (for
  example tracing an outline) happens in preparation or inside a counted guided block, never inside the play time.
- **Hands and materials.** The adult models with their own hands; the child's hand is never steered (help only if the
  child asks or offers it). Furniture is pointed at, never fetched or moved. Every step lists enough ordinary objects
  for what it actually asks (for example a model AND a copy), with honest stand-ins and their quantities; an object the
  family does not have is left out rather than given another object's name.
- **Integration.** Every tag is served inside the 3–4 activities, never one exercise per tag. One embedded revisit
  (1–3 min) per review id; for a GSB id it is the warm-up readiness check. 1–2 observation priorities only.
- **Observations.** Eligible ids only: focus or observe ids; on a **C** slot, review ids. Evidence scope `home`, or
  `home_preparatory` for context-limited / `SR-COLL` ids. Never a mastery claim. « Pas encore vu » is normal.
- **GS readiness.** GSB ids are never described as already learned; the children's French baseline and earlier
  schooling are unknown. « Pas encore vu » changes the support (the easier variant, or deferral of the dependent
  objective), never a deficit; each `ifNotYetSeen` states the concrete support for **today**, inside its block (the
  bridge's « supported step inside the GS session »), before any note about a later date. No CP-style drill.
- **Number targets: follow each record exactly.** The bands differ by kind of task, so no single cap applies to « all
  maths »:
  - PS object collections (count, make, conservation): up to three, voire four (QTY-01 / 03 / 04 / 06 / 08).
  - PS comparison of quantities (QTY-05): global, **without counting**, of very different collections (factor two or
    more), which may be large (for example six pencils against two).
  - PS oral number rhyme (QTY-09): 1 to 6, its own target; reciting further is welcome.
  - GS collections, conservation and rank: up to ten, voire au-delà (QTY-01 / 04 / 05, RNG-01 rank ≤ 10).
  - GS oral number rhyme (QTY-12): to 30, from any number, back from 10, by twos to 20 later in the year.
  - GSB readiness checks: their own from-4 targets (for example collections to six, oral rhyme to twelve).
  The frozen matrix and records are never narrowed or widened.
- **Patterns (PS MOT-02).** Copy **exactly** beside or below a model shown in full; give the child exactly the objects
  of the copy; never ask to continue a pattern beyond the model (continuation is a from-4 objective). Applies to PS
  09-08, 09-21 and 09-30.
- **Characters in pictures (PS CMP-01).** « Situer dans les illustrations » needs actual pictures: a household picture
  book in which the same character recurs, or simple pictures drawn by the parent before the session (household
  preparation, not project art). Puppets and hide-and-seek complement this, never replace it. Applies to PS 09-08
  (first focus) and 09-21, whose scenes follow Codex's actual card: Lili beside Nounours, under a cloth (head and
  front feet out), behind a cushion (head and upper shell visible). The card is optional and printed; the
  parent-drawn pictures and a household book stay the explicit fallback.
- **Language.** French first, with gesture and object. English appears only in the flagged parent bridge, or as a
  brief comfort or comprehension gist. The child may answer in any language. Concept and French are observed apart.
- **EVAR** (`SR-EVAR` safeguards; the September slots whose accepted records cite it: PS 09-09 and 09-21 for VIV-COR-01,
  PS 09-10 and 09-22 for EVR-CRP-03; GS 09-11, 09-14, 09-15, 09-24): fiction, puppets and toys; neutral words chosen
  by the family; no question about the child's own body, family or feelings; no secrecy promise. A worrying remark
  leads the adult to calm listening and appropriate local professional help. This list was derived from every
  September record's `shared_rule_refs`; each guide re-checks all of its own records rather than relying on the list.
- **Safety.** PS uses large items only (`SR-SMALL`): no magnets, balloons, button batteries, beads, grains, glass,
  heat or small loose parts. Whole crayons only, caps kept by the adult. GS small items stay supervised, away from
  the PS child, and are counted back. Movement follows `SR-MOVE` / `SR-HEIGHT`.
- **Home and privacy.** Ordinary household objects; no purchase or printer needed (printer-free variant always
  present). No child name, photo or family detail; no assumed city, climate, family structure or school.
- **Original text only.** Every comptine and story is an original Teka text, labelled as such, or a verified
  public-domain text (none used in the pilots). No commercial text. Recurring original characters: PS « Nounours »
  (the family's own soft toy) and « Lili la tortue » (introduced on PS 09-08, re-presented on 09-21); GS « Pilou le
  hérisson » (09-03) and the tale « Le renard et les dix poules » (09-15).
- **Media.** Text and ordinary-object games first. Illustrations are optional: Codex alone generates them from
  Claude's briefs. Claude draws no art, SVG or raster included. No `illustrations` key, asset reference or provenance
  is written until Codex's actual bytes exist and are reviewed. Current asset: `lili-three-scenes` (Codex; original 1024×1536 PNG `3cbafbca…`). The 960 px WebP `cd945a5c…`,
  100 400 B, is the single import asset, bound to the PS 09-08 and 09-21 story activities and displayed responsively by
  the existing CSS. The 320 / 640 px WebPs are prepared and unreferenced: not imported, not served, not selected by the
  current API. Root viewed all three WebPs: PASS (AI supervisory). The product print CSS prints the image in colour, so
  the monochrome check is a QA-only simulation of the image (render4: PS 09-08 and 09-21); Root's visual review of the
  rendered A4 and grayscale evidence is in progress. Licence: null by design for `codex_generated` (M35); the
  service-terms note is descriptive metadata only. Asset limits: 8 per import, 512 KiB each, 2 MiB total, 4 MiB request. Simple pictures the parent draws at home are household
  preparation, described in words. No paid media or network service; no invented licence. Audio: parent narration
  (no asset).

## 5. QA approach (each kind kept separate)

1. **Automated technical** (`computed_system` later): `tools/content/validate-september.ts` checks the accepted
   source pins, `buildProjection`, the strict `lessonContent` and import-date checks, `validateLesson` rules/2
   against the trusted slot tags, reserved markers, the path ↔ level / date binding, `home_preparatory` for
   context-limited ids, a PS small-object word screen (warnings), 44-slot coverage, any unexpected entry under
   `lessons/` or inside `PS/` / `GS/` (a failure), and strict arguments (unknown, repeated or missing values refused
   before any file is read). Plus
   `python3 tools/pedagogy/pedagogy.py check --require-sources` (baseline unchanged).
2. **Codex supervisory** (`ai_supervisory`): Root's per-lesson checklist (specification §10), French and linguistic
   accuracy, EVAR / safety / age band, consolidation handling, rendered-UI and A4 review. It is never recorded as
   human work.
3. **Human** (`human_self_attested`): only the owner, about what the owner actually reviewed. Never manufactured.
4. Structural validity is not pedagogical proof.

**Rendered review without credentials.** Proposed for Root's decision, not implemented:
- **(a)** A strictly labelled derivative copy of the drafts (titles prefixed with the rehearsal label), imported
  through the existing sealed `canonical_rehearsal` app on 127.0.0.1:3007 by a fictional `.test` `pedagogical_admin`
  (draft import and preview only: no owner role, decision or publication). Review at 360 / 390 / 768 / 1440 and in
  A4 print with the unchanged product CSS, plus a clearly labelled QA-only monochrome print simulation. The derivative
  is never promoted back.
- **(b)** A read-only private render harness. It would need new reviewed code.
Neither path bypasses auth or uses the owner's account.

## 6. Gates, in order

1. **Root pilot review** of the 6 files: done, CORRECTIONS REQUIRED; corrections applied in stage41_native03 and
   accepted by Root's re-review; pinned TypeScript validation 6 / 6 (stage41_native04).
2. Author the remaining 38 with the same rules; validator at 44 / 44 PASS; pedagogy check PASS. The accepted tests
   and contracts are unchanged; no app test mirrors the validator. Progress: the 19 remaining PS written
   (stage41_native04); the 19 remaining GS written and Root's findings M01–M33 applied (stage41_native05);
   44 / 44 valid; offline upload candidate assembled privately. Root's exact delta review done (gate 3).
3. Root's full semantic review of all 44, plus rendered QA via 5(a) or 5(b). Codex image briefs only if an activity
   needs one. Progress: Root's semantic and linguistic review 44 / 44 PASS after M34; M35 corrected; rendered QA via
   5(a) on the synthetic rehearsal: render4 technical PASS after three preserved failed attempts; Root's visual review
   in progress.
4. Root's index review → a normal commit on `codex/phase4-september-2026-content` → a normal push → exact-head CI
   success (all steps). Progress: the 65-path source commit is prepared for Root's index review; CI pending. The
   immutable candidate is the revision and manifest produced by the genuine import (gate 5), not the files.
5. **Canonical import (owner's participation required).** The sole `editorial_owner` cannot import or declare QA
   under the accepted RBAC; `pedagogical_admin` can. Options for the owner to decide: the owner personally receives
   `pedagogical_admin` through the reviewed provisioning procedure (owner present, dry run first) and uploads the
   reviewed body privately; or another reviewed decision. No agent grants a role, creates an account, uses or
   forges a session, or imports into SQL directly. The upload form refuses a body that names the revision counter (it
   supplies the current one), so a private UI-upload form of the reviewed body (the counter member removed, every other
   byte identical) is prepared outside Git; it is not imported.
6. **Report B** (`TEKA_EDU_PHASE4_SEPTEMBER_2026_CONTENT_REPORT.md`) is prepared and reviewed by Root **before** the
   owner's decision; it presents the package with human QA and owner acceptance marked PENDING.
7. The owner reviews in `/pedagogie` (22 + 22 by date, A4) and decides in their own words. October needs a separate
   approval.
