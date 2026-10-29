# TK-PED-ADD-0001 v1 — Consolidation-session observation priorities

> **Status (2026-10-29): Root-reviewed implementation (Root architecture gate 01, Phase 3E Workstream A, batch E1; Root's gate 02 review of E1); Phase 3E owner acceptance pending.** Prepared and implemented under the owner's explicit Phase 3E request (« For genuine consolidation-only sessions with no `focus_ids` and no `observe_ids`, allow one or two observation priorities to reference competencies already being revisited through `review_ids` »). This addendum has **not** received a separate owner acceptance of its own; it is part of the Phase 3E work that the owner reviews. The SQL mirror (migration 0020; Root's gate-02 source review of `f934dd9e…` passed, then was superseded by the gate-03 correction of this then never-applied file, §2.1, whose new exact review of `0e3deab4…` PASSED at Root's gate 04, together with 0021 `0ac1b052…`) and the effective wiring (batch A2: the editorial import selects rules/2; migration 0021 stamps the policy in each new manifest, the computed technical report and new presentations) were authored and, under Root's gates 04 / 04b (task Native04b, 2026-10-29 UTC), **actually run on new isolated E disposable PostgreSQL 17 databases only**: the rolled-back compile of 0020 + 0021 passed; 0020 / 0021 are frozen by their first committed apply in a retained empty Root QA database; the targeted real-PG tests pass 102 / 102 (SQL = Node on all 426 slots, the 19 under rules/2, the effective import / report / presentation path, the upgrade). No canonical or development database holds them, and no lesson exists. (At Native04, the same day, the Docker daemon was not running and nothing ran; kept as history.) Root-reviewed or implemented is distinct from the owner's acceptance of Phase 3E. No lesson is authored by this document.

| Field | Value |
|---|---|
| Identifier | `TK-PED-ADD-0001` |
| Version | v1 |
| Rules version it defines | `teka-lesson-rules/2` |
| Rules version it supersedes for new validation (wired in A2; effective once 0021 is applied) | `teka-lesson-rules/1` (kept as the historical control) |
| Amends | `docs/pedagogy/DAILY_LESSON_SPECIFICATION.md` §3, row `observation`, **for consolidation sessions only** |
| Does not change | any byte of `docs/pedagogy/` (specification, matrix, calendar, competencies, progression, protocol); dates; competency mapping; checkpoints; statistics |
| Implementation | `src/shared/contracts/lesson.ts` (`validateLesson(…, { rules: "teka-lesson-rules/2" })`); `src/server/db/migrations/0020_editorial_lesson_rules_v2.sql` (five-argument `teka_editorial_lesson_issues`, authored, not applied); A2: `src/server/editorial/service.ts` (the import selects rules/2) and `src/server/db/migrations/0021_editorial_lesson_rules_effective.sql` (manifest `lessonRules`, guard, import / technical report / presentation; authored, not applied) |

## 1. Why (R81, finding D2-F1)

The accepted annual matrix (`COVERAGE_MATRIX_2026_2027.csv`) has **19 of its 426 level / date slots** (17 PS, 2 GS; 6 in September 2026) whose planned tags are **revisits only**: no `focus_ids` and no `observe_ids`. Their planning note says so explicitly: « No new focus today: consolidation session (revisits, observations or readiness checks only) ». The accepted daily specification (§3) asks every session for **1-2 observation priorities chosen from the `observe_ids` (or a focus id)**. On those 19 slots that set is empty, so no lesson can satisfy the accepted contract (TypeScript `observation_not_planned`; SQL 0018 `teka_editorial_lesson_issues`). The conflict is between the lesson contract and the plan's own intent, not in the plan itself. Phase 3D only accommodated fictional fixtures in disposable databases; that accommodation stays exactly as it is and is not a production rule.

Independently reproduced: Root's original source analysis (`root-slot-review.py`) and this batch's unit suite (`tests/unit/lesson-rules.test.ts`) both find 426 slots, 213 per level, the same 19 consolidation slots, and an eligible observation candidate on every slot under the rule below.

## 2. The rule (`teka-lesson-rules/2`)

Everything in `teka-lesson-rules/1` (the accepted §3 rules) is unchanged **except the observation-priority rule** (and, since Root's gate 03, the stricter enforcement of already-required one-per-id records, §2.1), which becomes:

1. **Consolidation session.** A slot is a consolidation session when its **trusted sealed slot tags** (the curriculum projection, never the lesson document's own links) are non-empty and **all** of kind `review` — that is, it has review tags and no focus and no observe tag.
2. **Eligibility.** On a consolidation session, the observation priorities are chosen among **that slot's review ids**. On **every other slot**, eligibility is unchanged: the slot's observe ids or focus ids.
3. **Cardinality and distinctness (every slot).** A lesson has **1 or 2** observation priorities, and they are **distinct**.
4. **Same rule for every content origin.** It does not depend on the content origin or on the database: there is no fixture-only exception in `teka-lesson-rules/2`.

Issue codes (stable, Node and SQL): `observation_count` (not 1-2), `observation_duplicate` (a priority repeats), `observation_not_planned` (a priority is not eligible), and in SQL only `lesson_rules_version` (the five-argument helper was called with any version other than `teka-lesson-rules/2`). All other issue codes are those of `teka-lesson-rules/1`.

### 2.1 Tighter enforcement of already-required records (Root gate 03, 2026-10-29; not a pedagogical change)

Distinct from the changed consolidation eligibility above. The accepted specification already requires **exactly one** record per id: the competency links equal the slot's tags, one readiness check per readiness bridge, one embedded revisit per review id, one success-indicator group per focus id. The historical comparison used **sets**, so a duplicate passed (Root's finding E-A-MULTIPLICITY, `docs/RISKS.md` R92; it predates Phase 3E). In `teka-lesson-rules/2` these four records are compared with the **trusted slot tags** with their multiplicity (order stays free), under the existing codes `matrix_links_not_exact`, `readiness_checks_not_exact`, `embedded_revision_not_one_per_review` and `success_indicators_not_one_per_focus` (each reported at most once). Nothing else changes: no new calendar, tag, competency, checkpoint, objective, mastery, evidence-scope or activity-budget rule; one competency may still be served by several activities; the prose list inside an indicator group keeps its policy. `teka-lesson-rules/1` and the frozen four-argument SQL helper keep the set comparison as the historical control. Authored in `validateLesson` and in the never-applied migration 0020 (corrected in place under Root's explicit authorisation); verification on PostgreSQL is pending.

## 3. What this addendum is NOT

- **No artificial focus** and **no new competency**: nothing is introduced to satisfy a schema.
- **Not a planned formal checkpoint.** It adds no matrix tag, changes no date and does not count toward the matrix's « two observations at least 7 days apart » per target. It is the session's observation *priority*, recorded like any observation with its actual date (§6 of the specification: planned versus spontaneous observations).
- **No automatic attainment.** Observing a revisited competency never marks it demonstrated; the parent records what is actually seen on the three-dimension scale (`SR-OBS`), including « not yet seen ».
- **No calendar, checkpoint or statistics change**, and no change to the accepted competency mapping.
- **No new lesson-time evidence-scope semantics.** This batch does not add a lesson-time check of `evidenceScope`; the existing recording-time guard (below) is the authority.

## 4. Safeguards (apply unchanged; restated for the 19 slots)

- **Session shape.** 3-4 main activities, PS 10-15 min of adult guidance in short blocks, GS block rules, about 45 min nominal and flexible, one embedded revisit per review id, materials and `SR-SMALL`, fatigue exits: all unchanged and still enforced.
- **PS revisits.** Every revisited PS target on these dates was **introduced by a focus at least 10 days earlier** (checked against `competencies.json` in the unit suite). Observing it is the spiral's « revisit → observe » step, during play.
- **GS readiness bridges (GS 2026-09-01, 2026-09-02).** The review ids are **from-4 readiness bridges with NO first focus**: they establish readiness; they are **never** described as previously introduced or learned (the children's French baseline and prior learning are unknown). The observation priority *is* the warm-up readiness check, not a second formal observation. A « not yet seen » result changes the plan (the easier bridge-level variant or deferral of the dependent objective), never a deficit, and no prior attainment is invented.
- **Context-limited and collective-only objectives (`SR-COLL`, `context_limited`).** Seven PS dates (2026-09-28, 2027-05-12, 2027-06-07, 2027-06-09, 2027-06-11, 2027-06-17, 2027-06-24) include such an id. If it is chosen, the home observation stays **preparatory** (`home_preparatory`) and is **never** authentic demonstrated attainment. The existing recording-time guard stays in force: `observation_context_guard` (migration 0013, frozen) refuses « demonstrated » on a context-guarded observation without authentic evidence. **No affected slot consists only of context-guarded ids**, so a non-guarded priority always exists.
- **EVAR (`SR-EVAR`, specification §7).** Two affected dates carry an `SR-EVAR` reference: **PS 2026-09-21** (`TK-PS-VIV-COR-01`, body parts) and **PS 2027-06-09** (`TK-PS-EVR-SOC-01`). There: fiction, characters and puppets, neutral body vocabulary chosen by the family, no disclosure request about the child's own body, family or feelings, and no extra counted EVAR session.

## 5. Official curriculum basis and limits

- Root consulted the current official consolidated programme on Éduscol (63 pages; cover editions BO n°41 of October 2024 and BO n°19 of May 2026), **PDF pages 4-6**: development-aware play, repeated learning in varied contexts, observation of the child and reinvestment of prior learning support this adaptation. Source: <https://eduscol.education.gouv.fr/sites/default/files/document/programme-cycle-1-consolide-127565.pdf> (`SRC-CUR-2026`; the accepted plan already cites its re-investment principle at PDF p.6 / printed p.5). Root also verified <https://www.education.gouv.fr/bo/2026/Hebdo19/MENE2608627A> (application in 2026-2027) and <https://www.education.gouv.fr/programmes-l-ecole-maternelle-4193>.
- **The Ministry does not prescribe Teka's review-id predicate.** The rule above is a **Teka home-adaptation choice** consistent with those principles, not an official requirement.
- **Pending verification gate (E1 wording, kept as history).** Re-hashing the pinned PDF (`SOURCES.md`, SHA-256 `15f244ef…`) against the current publication is a later verification gate; this web read does not complete it.
- **Current source verification (Root, gate 02, 2026-10-29), recorded separately from the earlier snapshot.** Root's fresh official downloads now match the accepted pins: the consolidated curriculum `15f244ef…bee8a` (1 006 174 bytes) and the EVAR document `7090b6e2…a9a97` (243 580 bytes); Root's local cache of all three pinned PDFs matches too, and Root read the official EVAR PDF pp.10–11 online. The accepted files are preserved unchanged. `SR-EVAR` applies on PS 2026-09-21 as well as PS 2027-06-09 (§4).

## 6. The 19 affected slots (policy suitability, not authored lessons)

Ids abbreviated (`TK-PS-…`, `TK-GSB-…`). « Introduced » = days since the target's first focus. Flags: `COLL` = context-limited or `SR-COLL` (home-preparatory only), `EVAR` = `SR-EVAR` reference. Suitability notes are Root's review (gate 01); they describe how the rule can apply, not lesson content.

| # | Level / date | Review ids (introduced; flags) | Suitability (Root) |
|---|---|---|---|
| 1 | PS 2026-09-21 | VIV-COR-01 (12 d; **EVAR**), MTH-MOT-02 (13 d), LNG-CMP-01 (13 d) | familiar body / pattern / story-character revisits; SR-EVAR body safeguards |
| 2 | PS 2026-09-23 | LNG-GES-01 (14 d), MTH-QTY-03 (14 d) | motor / graphic play and small collections; PS quantities and fatigue limits |
| 3 | PS 2026-09-28 | VIV-COR-03 (12 d), LNG-DIS-01 (25 d; **COLL**), MTH-QTY-09 (25 d) | hygiene, oral interaction and counting; the oral collective dimension stays preparatory |
| 4 | PS 2026-09-30 | TSP-DUR-01 (12 d), LNG-PHE-01 (23 d), MTH-MOT-02 (22 d) | simple waiting / listening / pattern revisits; no imposed prolonged waiting |
| 5 | PS 2027-05-06 | VIV-OBJ-02 (83 d), LNG-GES-03 (153 d) | material transformation and spatial graphic references; tools and safety checked |
| 6 | PS 2027-05-12 | ART-PRA-03 (83 d; **COLL**), LNG-ORE-01 (146 d), MTH-FRM-02 (182 d) | pretend play, oral / written relation and shape; collective staging stays preparatory |
| 7 | PS 2027-06-02 | LNG-VOC-02 (205 d), MTH-QTY-02 (175 d), TSP-TRP-03 (201 d) | familiar vocabulary, one-more and temporal terms; no new performance demand |
| 8 | PS 2027-06-07 | LNG-PHM-02 (269 d), MTH-MOT-02 (272 d), TSP-EXS-05 (199 d; **COLL**) | rhymes / patterns / routes; the school-setting route objective stays preparatory at home |
| 9 | PS 2027-06-09 | LNG-LNM-01 (84 d), EVR-SOC-01 (197 d; **EVAR**), PHY-EQU-02 (195 d; **COLL**) | name letters, equal access to activities / jobs through fiction, safe movement; EVAR and context safeguards |
| 10 | PS 2027-06-11 | LNG-PRE-02 (77 d), TSP-REP-02 (84 d), PHY-EXP-02 (192 d; **COLL**) | intentional marks, movement representation / expression; collective expression stays preparatory |
| 11 | PS 2027-06-14 | TSP-CHR-05 (73 d), MTH-QTY-08 (77 d), LNG-PHM-01 (208 d) | planning two familiar activities, small quantities / numerals and syllables; observation is descriptive |
| 12 | PS 2027-06-16 | LNG-DIV-01 (202 d), MTH-QTY-01 (170 d), PHY-DEP-02 (274 d) | familiar French / other-language songs, quantity invariance and movement; French-first and safe space |
| 13 | PS 2027-06-17 | LNG-GES-02 (202 d), PHY-COO-01 (196 d; **COLL**), ART-VOX-02 (192 d; **COLL**) | visual guidance in tracing, simple game roles and clear singing; social dimensions stay preparatory |
| 14 | PS 2027-06-18 | LNG-GES-03 (196 d), ART-INS-02 (193 d), ART-GRA-02 (190 d) | spatial references, sound expression and familiar patterns; no new trace-precision demand |
| 15 | PS 2027-06-23 | LNG-GES-01 (287 d), MTH-FRM-01 (292 d), TSP-REP-01 (187 d) | motor / graphic play, sorting shapes and routes; age-appropriate material safety |
| 16 | PS 2027-06-24 | LNG-ORE-01 (189 d), MTH-MOT-01 (167 d), ART-PRA-02 (185 d; **COLL**) | speech / writing link, simple pattern memory and roles; collective play stays preparatory |
| 17 | PS 2027-07-02 | LNG-CMP-01 (297 d), MTH-QTY-04 (294 d), PHY-EXP-03 (176 d) | familiar story characters, collections to 3 / 4 and expressive movement; no terminal mastery assertion |
| 18 | GS 2026-09-01 | GSB-LNG-VOC-02, GSB-MTH-QTY-04 (readiness bridges, no first focus) | from-4 vocabulary / category and quantity readiness; prior learning and French baseline unknown |
| 19 | GS 2026-09-02 | GSB-LNG-VOC-01, GSB-LNG-GES-03, GSB-LNG-GES-01 (readiness bridges, no first focus) | from-4 vocabulary and graphic posture / joint-coordination readiness; supportive baseline, no assumed attainment |

All 19 are judged pedagogically appropriate under the safeguards of §4 (Root, gate 01). Objective texts, source pages and age bands: `docs/pedagogy/competencies.json`.

## 7. Versioning and activation

- `teka-lesson-rules/1` stays the **default** of `validateLesson` and the frozen four-argument SQL helper of 0018, so in E1 every caller (the Phase 3D fixture import, the technical report, the 3C seeder and the accepted tests) behaved exactly as before (since A2, the editorial import and the technical report of new revisions select rules/2: see below; the 3C seeder keeps the default). It is kept as the **historical negative control**: under it the 19 canonical witnesses are refused, and its fixture-only fallback stays limited to fictional content in disposable databases. It is not an active loophole for genuine content.
- `teka-lesson-rules/2` is selected **explicitly** (`{ rules: "teka-lesson-rules/2" }`); combining it with the legacy fixture option is refused as a programming error. In SQL it is the **five-argument** helper `teka_editorial_lesson_issues(c, crev, lvl, d, rules)` (no default: `rules` is required), which accepts only `'teka-lesson-rules/2'` and otherwise answers `lesson_rules_version`.
- **E1** authored the leaf contract, the SQL mirror and tests. **E2** (separately reviewed) switches BOTH the effective service validation and the SQL import / technical report to rules/2 and stamps the rules version in the computed technical evidence and the presentation / review provenance. The lesson JSON schema and the accepted curriculum projection do not change for this policy.
- **A2 (Root's gate 02; authored, not applied).** The editorial service validates every new import with rules/2 (selected in the service only: no request body, caller or mode chooses a version). Migration 0021 persists **`lessonRules: "teka-lesson-rules/2"` in each NEW immutable manifest** (server-derived and bound by the manifest SHA-256; nobody types it), validates the import with the five-argument helper, and makes the computed technical report and every new presentation state the policy of THAT revision (`lessonRules`, `lessonRulesSource` = `manifest` or `legacy_default`). Manifests written before 0021 (fictional fixtures only; the test-only seeder still writes such manifests) have no key and keep **rules/1** when their report is recomputed, so old evidence is never relabelled as rules/2. An unknown or ill-typed version, an explicit rules/1, or a canonical manifest without rules/2 **fails closed** (SQL 23514 `package_revision_lesson_rules`). The canonical import refusal stays; canonical activation is a later, distinct gate.

## 8. History

| Date | Version | Change |
|---|---|---|
| 2026-10-29 | v1 | Created (Phase 3E E1, Claude Code CLI under Root's gate 01). Root-reviewed implementation; Phase 3E owner acceptance pending |
| 2026-10-29 | v1 (unchanged rule) | Phase 3E A2 (Claude Code CLI under Root's gate 02): status, implementation row, current source verification and §7 activation updated; the rule itself is unchanged. Effective wiring authored, not applied |
| 2026-10-29 | v1 (unchanged eligibility rule) | Root gate 03 (Claude Code CLI, task Native03): §2.1 added — rules/2 enforces the exact one-per-id multiplicity the accepted rules already require (finding E-A-MULTIPLICITY); the consolidation eligibility rule is unchanged; the never-applied 0020 corrected in place, new exact Root review pending; status line updated |
| 2026-10-29 (UTC; local 2026-10-30) | v1 (unchanged rule) | Root gate 04 (Claude Code CLI, task Native04): Root's exact source review of 0020 `0e3deab4…` and 0021 `0ac1b052…` passed; status line updated. The authorised PostgreSQL validation did not start (Docker daemon not running); nothing applied; rule text unchanged |
| 2026-10-29 (UTC; local 2026-10-30) | v1 (unchanged rule) | Root gate 04b (Claude Code CLI, task Native04b): after Root's one-time Docker start, the PostgreSQL validation actually ran on new E disposable databases: rolled-back compile PASS; 0020 / 0021 frozen by their first committed apply (retained empty Root QA database); targeted real-PG 102 / 102 PASS; pinned Node 24 unit 670 / 670. Status line updated; rule text unchanged |
