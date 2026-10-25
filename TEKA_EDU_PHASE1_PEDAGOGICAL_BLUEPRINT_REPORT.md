# TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT (final, for owner review)

Date: 2026-10-25 · Author: Claude Code CLI (documentation/implementation agent) under Codex supervision · Scope: Phase 1 pedagogical blueprint and documentation only.

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (the owner has NOT approved Phase 1).** Phase 2 is **not** authorised and no monthly lesson package has been authored. This report keeps two kinds of evidence separate. **Codex's independent review** is 35/35 named verification categories from a checker that Codex wrote, and Codex itself ran it independently on the final delivered data. **Claude's self-validation** is 57/57 checks in `validate.py`, which this agent wrote and ran. This agent did not author the independent checker.

Navigation: [docs/pedagogy/README.md](docs/pedagogy/README.md) · [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md)

## 1. Verdict

| Item | Result | Attribution |
|---|---|---|
| **Overall Phase 1 verdict** | **PASS**: source inventory, date coverage and the EVAR all-notions requirement are complete; no substantive blocker remains | Supervisor (Codex) final pedagogical verdict, given after its completed independent verification of the final data |
| Independent review | **35/35** named verification categories pass on the final data (`checks_failed: []`), including the strengthened `coverage.evar_specific_sessions_axes_and_all_notions` | Checker authored by **Codex** (`independent_review.py`, standard library, imports no Claude helper). **Codex ran it independently** on the final delivered data: twice after the round-4 data became final, and again after correcting its own limitation text. It verified the four changed matrix rows, PS 7/7, GS 9/9, GS 8 tags on 14 dates, the current audited data hashes and the unchanged calendar ([`CODEX_INDEPENDENT_REVIEW.json`](docs/pedagogy/CODEX_INDEPENDENT_REVIEW.json), byte-identical copy; [provenance note](docs/pedagogy/CODEX_INDEPENDENT_REVIEW_PROVENANCE.md)) |
| Self-validation | **57/57** checks pass; one documented soft exception (§7). Both EVAR checks now require complete notion-set equality, three sessions and three axes | Claude: `validate.py` ([`QA_EVIDENCE_PHASE1.json`](docs/pedagogy/QA_EVIDENCE_PHASE1.json)), rerun after the final change |
| EVAR all-notions requirement (EVAR PDF pp.10, 12, 14) | **Resolved.** The three specific sessions together tag every band notion: **PS 7/7, GS 9/9** | Codex-directed six touchpoints, implemented by Claude (§3) |
| Owner Phase 1 acceptance | **Pending.** This is the ordinary owner review, not an extra process gate or a blocker | Owner |

The verdict covers planning and source coverage only. It is not a measure of child attainment, and it does not mean the owner has approved anything. No application tests or production checks were run, because none exist in Phase 1.

## 2. Authentication and runtime evidence (this final session)

The basis is native Claude Max authentication with `apiKeySource: none`. This agent did not inspect credentials, auth stores or environment values, did not change authentication and did not diagnose it.
- Supervisor-verified (Codex receipt, 2026-10-25): executable `/Users/Apple/.local/bin/claude` 2.1.310; native sanitized status outside the sandbox `loggedIn: true`, `authMethod: claude.ai`, `apiProvider: firstParty`, `subscriptionType: max`; delegated sessions ran with `ANTHROPIC_*` and alternate-provider selector variables removed per process.
- This final session's own init event (`/private/tmp/teka-phase1-audit/delegation-04.events.jsonl`, sanitized fields only): `apiKeySource: none`, `model: claude-opus-5-5`, `claude_code_version: 2.1.310`, `permissionMode: acceptEdits`.
- Evidence-closure session (three documentation files only; init event in `/private/tmp/teka-phase1-audit/delegation-05.events.jsonl`, sanitized fields only): `apiKeySource: none`, `model: claude-opus-5-5`, `claude_code_version: 2.1.310`, `permissionMode: acceptEdits`. The session-04 evidence above stays as the historical record.
- No Anthropic API/SDK inference, API fallback or alternate provider was used. Any cost figure the CLI prints is not evidence of billing.

## 3. Final correction round (round 4): EVAR all-notions correction

**Source requirement.** Each EVAR band page (EVAR PDF pp.10, 12, 14) states: « Les trois séances spécifiques doivent aborder l'ensemble des objectifs d'apprentissage et des notions et compétences associées ». The three specific sessions must therefore address, together, **every** objective and associated notion of the band, not only the three axes. Before this round they tagged 5 of 7 PS notions and 5 of 9 GS notions.

**Six Codex-directed touchpoints on four existing session rows.** Each one deepens or revisits a notion that was already introduced. None is a new introduction, and every first-focus date is unchanged.

| # | Level / session date | Added id | Cell | Prior / next formal event of that id | Row tags (cell) |
|---|---|---|---|---|---|
| 1 | PS 2026-11-12 (session 1/3) | `TK-PS-EVR-CRP-01` | `review_ids` | 2026-10-30 / 2026-11-19 (13 / 7 days) | 4 -> 5 (revisit 1 -> 2) |
| 2 | PS 2027-05-05 (session 3/3) | `TK-PS-EVR-REL-02` | `focus_ids` (deepening; first focus stays 2026-12-15) | 2027-03-25 / 2027-06-21 | 4 -> 5 (focus 0 -> 1) |
| 3 | GS 2027-02-18 (session 2/3) | `TK-GS-EVR-CRP-03` | `review_ids` | 2027-02-01 / 2027-06-07 | 7 -> 8 (revisit 2 -> 3) |
| 4-6 | GS 2027-05-14 (session 3/3) | `TK-GS-EVR-REL-01`, `TK-GS-EVR-SOC-01`, `TK-GS-EVR-SOC-03` | `focus_ids` (deepening) | 2026-12-24 / 2027-06-17; 2027-04-12 / 2027-06-09; 2027-03-18 / 2027-06-02 | 5 -> 8 (focus 0 -> 3) |

All additions respect the 3 focus / 3 revisit / 2 observe caps and the 7-day spacing of planned formal checkpoints. The generator asserts both, and both validators recheck them. PS 2027-05-05 now carries three related notions (`CRP-04`, `REL-01`, `REL-02`). GS 2027-05-14 carries four (`CRP-01` plus the three added ones), to be integrated in one coherent, age-appropriate activity rather than four separate drills.

**Implementation.**
- Generator: `build.py` has an explicit `EVAR_ALL_NOTIONS` table, applied after the sessions are marked. It asserts the session date, the prior introduction, the cell caps, the 7-day spacing and full notion coverage, so regeneration keeps these exact additions.
- `planning_note`: the four rows now list the extra ids under "Deepen" or "Quick revisit" and add one explicit "EVAR all-notions touchpoint" sentence. The two `05-05`/`05-14` rows no longer say "No new focus today".
- JSON: the `focus_dates`/`review_dates` arrays of the six records were regenerated from the amended matrix.
- New generated **EVAR specific session coverage crosswalk** in [`ANNUAL_PROGRESSION_2026_2027.md`](docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md) §11. It lists every notion id per session and confirms the union PS 7/7 and GS 9/9, with 0 notions repeated across sessions, so no repetition stands in for a missing notion. It is a planning crosswalk, not a dated lesson. The specific sessions cumulatively revisit every notion, and the everyday integrated EVAR moments continue.
- No activities, materials or dialogues were authored for these dates. Future monthly authoring integrates the tags into 3-4 activities within the existing time budget. There is no additional workload gate and no request to the owner.
- Narrative updated: annual progression §8 (via `annual_head.md`), daily specification §1 rule 7 (GS 8-tag dates 12 -> 14) and §7, the inventory requirements row, README, PROJECT_CONTEXT (v2.3) and this report.

**Self-validator.** The two existing checks `evar.PS/GS.three_specific_sessions_cover_three_axes` were replaced in place by `evar.PS/GS.three_specific_sessions_cover_three_axes_and_all_notions`. They require 3 sessions, the 3 axes **and** set equality between the session EVAR ids and all band notions. The total stays 57 and was not inflated.

**Data integrity (path-level diff against `/private/tmp/teka-phase1-audit/before_round4/`).**
- `calendar_2026_2027.csv` is **byte-identical**.
- `COVERAGE_MATRIX_2026_2027.csv`: **exactly 4 rows changed, by exactly 6 appended ids**. No existing id was moved or removed, and the other 422 rows are unchanged.
- `competencies.json`: only the `schedule` objects of the 6 records changed, aligned with the matrix. No top-level key changed.
- The PS/GS frameworks changed only in those 6 "Scheduled" lines.
- `ANNUAL_PROGRESSION_2026_2027.md` changed through its head template and its generated tables.

## 4. Correction history

| Round | Trigger | Result |
|---|---|---|
| 1 | Initial Phase 1 draft | 446 records, 213-date calendar, 426-slot matrix and narrative docs created |
| 2 | Codex review round 1: 35 findings | All addressed (table below), including **33 continuation-page source citations corrected** and 2 explicit multi-page spans; matrix and calendar byte-identical to the pre-round-2 snapshot at that time |
| 3 | Codex independent review plus 4 final editorial actions | Direct EVAR URL from the Codex receipt; plosive exemption scoped to the isolated letter-sound benchmark; 7-day rule limited to planned formal checkpoints; duplicate PS heading removed. Matrix and calendar were byte-identical in that round. Its EVAR item (instruction 5: "three sessions cover the three axes") was **later withdrawn**, see round 4 |
| 4 (this) | EVAR all-notions requirement | See §3. The matrix changed in exactly 4 rows (6 additions); the calendar is unchanged |

**Candid account of the EVAR criterion.**
- The initial review criterion, in both the independent check and Claude's self-check, tested only three sessions and three axes. It missed the explicit clause on EVAR PDF pp.10, 12, 14 that the three sessions must address all objectives and notions of the band.
- In round 3, Claude flagged the clause in an implementer note but, following Codex instruction 5, made no change.
- Codex then reread the source sentence and the age-band tables. It acknowledged that the criterion was insufficient, withdrew instruction 5, strengthened its independent check (which failed 34/35 before the correction, as expected) and directed the six exact touchpoints.
- The corrected criterion passes in both validators: independent 35/35 and self 57/57.

Round 2 resolutions (Codex findings 1-35):

| # | Finding | Resolution |
|---|---|---|
| 1, 8 | PS / GS literal data checks | 123 PS records (116 + 7 EVAR), 173 GS records (162 + 9 EVAR + 2 DIV); all required fields present |
| 2 | PS CHR-01 stage vs prerequisite SYN-02 | Stage set to 2; GS OBJ-04 set to 3; no scheduler stage lifts; stage-order self-check |
| 3 | PS QTY-02 "avoid numbering one by one" | Distinguishes rote labelling from legitimate one-to-one counting |
| 4 | SR-SMALL loose grains | No loose grains/seeds/beads for PS; large substitutes or sealed, adult-checked containers |
| 5 | SR-EVAR trusted adult | The parent is not presented as the only or automatically safe trusted adult |
| 6, 14 | Page citations on continued tables | **33 records corrected**; spans `TK-GS-LNG-SUP-02` PDF pp.17-18 and `TK-GS-VIV-OBJ-03` PDF pp.62-63; all 415 principal-programme start pages match the Codex mapping |
| 7 | Final checks scope | Self-validator scope widened (dates, rows, anchors, DAG, timing, loads, recurrence, context limits) |
| 9 | GS LNM-01 "most letters" | Interim cue plus a final all-26-letters observation |
| 10 | GS LSN-02 "word family" | Auditory same/different discrimination wording |
| 11 | GS PRE-02 limit | Age-appropriate GS encoding preserved; only CP-style tests and compulsory reading excluded |
| 12 | GS SOC-01 cues | Similarities and differences on fictional supports; anti-stereotype cue; no disclosure |
| 13 | Aquatic proxy evidence | Preparatory-only cues; `context_limited` / `attainment_rule`; authentic-setting evidence only |
| 15, 16 | Start date / English fading | Entry date and baseline UNKNOWN until set/observed; fading by observation (S1-S4), no deadlines |
| 17 | 45-minute arithmetic | PS 45 with 13 guided minutes (max 15); GS example and maxima 45; Block 4 replaces time |
| 18 | Goals in English | Goals and instructions in French; optional flagged English parent note |
| 19 | Activities vs tags | 3-4 main activities in total; tags integrated; at most 1-2 observation priorities |
| 20 | Readiness failure | "Not yet seen" never blocks participation; triggers easier variant or deferral |
| 21, 22 | Approval protocol | Natural-language acceptance bound to the manifest hash; production always separate |
| 23 | EVAR URL; pdfinfo | pdfinfo item removed; URL left `null` in round 2 rather than guessed. **Resolved in round 3** from the Codex receipt |
| 24, 32 | Status / "independent" wording | Self-validation labelled as Claude-authored; banners finalised in round 3 |
| 25 | "Combien il y en a ?" | Replaced; guarded |
| 26-29, 31 | Late start / catch-up | Nullable owner-chosen start date; worked example generated from the matrix; priority bank |
| 30 | Kinshasa assumption | Date convention only; seasons from local observation |
| 33-35 | PROJECT_CONTEXT | Verified auth entry; dated Phase 0 facts; DNS protection scoped |

## 5. Curriculum mapping completeness

| Domain | Before 4 -> PS targets | From 4 -> GS bridges (+ terminal GS targets) | From 5 -> GS targets |
|---|---|---|---|
| D1 Language | 27 | 35 (+2 linguistic-diversity terminal targets) | 39 |
| D2 Mathematics | 17 | 28 | 35 |
| D3 Physical activity | 12 | 12 | 15 |
| D4 Artistic activity | 24 | 26 | 26 |
| D5 Time and space | 22 | 21 | 29 |
| D6 Living things, matter, objects | 14 | 15 | 18 |
| EVAR (notion level, separate programme) | 7 | 13 | 9 |
| **Total** | **123** | **150 (+2)** | **171** |

There are 446 records: 296 targets and 150 bridges. Codex independently counted the same source rows. The main programme has 116 before-4 + 139 from-4 + 162 from-5 = **417** rows. The 139 from-4 rows **already include** the 2 terminal linguistic-diversity (DIV) rows, which are assigned as GS targets instead of bridges (so 137 from-4 rows are bridges). Adding the 29 EVAR notions (7 + 13 + 9) gives 417 + 29 = **446**. The 2 DIV rows are not counted a second time. 41 targets carry `SR-COLL`. Two are `context_limited`: `TK-GS-PHY-EQU-02` (aquatic) and `TK-GS-ART-SPE-03` (meeting artists). For these, Teka provides source coverage only, and home proxies never count as attainment.

## 6. QA results, separately attributed

**Codex independent review (35/35 named categories).** The checker is Codex-authored, and Codex ran it independently on the final delivered data (35/35). The categories cover:
- calendar: bounds, eligibility rule, monthly counts, holiday exclusions, Sunday rule, metadata, breaks, late-start example;
- matrix and inventory: slots, IDs and roles, independent source counts, EVAR counts, age rules, domains and fields;
- references: curriculum pages (415 mapped, 0 mismatches), EVAR pages, spans, pinned PDF hashes;
- graph: validity and acyclicity;
- coverage: matrix references, daily caps, coverage minima, sequence and spacing, three months, JSON/CSV agreement, prerequisite order, bridges before dependents, daily French and weekly maths, and EVAR sessions (three sessions, three axes **and every band notion**);
- other: context limits, deliverables, scope (no app, Git or dependencies), kickoff file unchanged, and separate inspection of the Claude self-checks.

The `audited_data_hashes` the checker recorded equal the delivered `competencies.json`, `COVERAGE_MATRIX_2026_2027.csv` and `calendar_2026_2027.csv`. Codex's manual review covered:
- paraphrase fidelity, all 33 corrected page starts and both spans;
- French transition, duration arithmetic, safety and context-limited evidence;
- monthly acceptance and late-start semantics;
- a full reread of the owner's Phase 1 attachment;
- the reread of the EVAR all-notions sentence;
- a complete reading of the final EVAR crosswalk and of this report.

**Claude self-validation (57/57; Claude-authored `validate.py`, final run after all round-4 changes).**

| Metric | PS | GS |
|---|---|---|
| Targets | 123 | 173 |
| Touchpoints per target, min / avg | 6 / 7.39 | 5 / 6.05 |
| Min observations / revisits per target | 2 / 2 | 2 / 1 |
| Min spacing between planned formal checkpoints | 7 days | 7 days |
| Span first->last touchpoint, min / avg | 88 / 189.5 days | 89 / 177.0 days |
| Min distinct months per target | 3 | 3 |
| Avg tags per date (focus/revisit/observe) | 4.27 (1.16/1.94/1.16) | 5.64 (1.69/2.30/1.65) |
| Max integrated tags per date (dates) | 6 (25) | 8 (14), within 3/3/2 caps |
| Dates with no focus | 56 | 46 |
| EVAR notions tagged in the three specific sessions | 7/7 | 9/9 |

Calendar: 219 weekdays, 6 weekday holidays, 213 eligible dates per level (monthly 22, 22, 21, 22, 19, 20, 23, 21, 20, 21, 2). The 24 eligible weekdays inside ordinary school breaks are kept, with no Monday shift. 39 dates fall before the 2026-10-26 worked example.

The EVAR specific sessions are on unchanged dates:
- PS: 2026-11-12, 2027-01-28 and 2027-05-05;
- GS: 2026-11-26, 2027-02-18 and 2027-05-14.

Each level's three sessions cover all three axes and every notion of the band.

## 7. Workload and soft-span notes

- **Soft span:** two targets miss the soft 90-day first-to-last preference: `TK-PS-TSP-CHR-05` (88 days) and `TK-GS-LNG-GES-02` (89 days). Both still span at least three months. This is a documented exception, not a failure.
- **GS load:** 8 integrated tags on 14 dates (12 before the EVAR correction, plus GS 2027-02-18 and 2027-05-14), within the 3/3/2 caps. Monthly authoring folds them into 3-4 main activities with at most 1-2 observation priorities. If tags cannot be integrated naturally, the matrix is revised (reviewed like content); the owner is not asked for an extra permission step. PS maximum stays 6 tags (25 dates).

## 8. Language-transition strategy (summary)

Every activity, lesson goal and instruction is in French. English is selective parent support plus brief comprehension, safety or comfort support for the child. It fades as the parent observes understanding and wellbeing, with no calendar deadlines. The family's English outside Teka is unaffected, and the child's English or mixed answers are welcome. Each observation records concept, French comprehension, French production, independence and evidence scope separately. Spontaneous observations can be recorded at any time.

## 9. Formerly unresolved items, limitations and notes

**Resolved**
1. **Direct EVAR PDF URL: resolved** using the Codex receipt (Codex followed the official Eduscol link and downloaded the bytes matching the pinned hash).
2. **Owner Phase 1 attachment: resolved.** Codex reread it in full and confirms all applicable decisions are accounted for. This agent did not open it.
3. **API authentication: no blocker remains** (native Max auth, `apiKeySource: none`).
4. **EVAR three-session coverage: fully resolved.** The source's explicit all-notions requirement (EVAR PDF pp.10, 12, 14) is met in the matrix: PS 7/7 and GS 9/9 (§3), and both validators check it. It needed no owner ruling, because it follows an explicit source requirement. It is not deferred to monthly authoring, and no open question remains.

**Known unknowns (not blockers)**
- Each child's actual Teka entry date and French baseline remain UNKNOWN until the owner sets them or they are observed.
- Optional family preferences are also unknown: the parent's French confidence and audio needs, which family languages are welcome, the school's cursive model and letter-sound sequence, and preferred body-part vocabulary.

**Real context limitations**
- Teka is a home supplement. School-hour physical education, class-group and collective elements (`SR-COLL`), aquatic settings and meeting real artists cannot be reproduced at home. They are traced and prepared, but never marked attained from home proxies.
- Calendar inputs come from Codex's Phase 0 visual verification. The holiday ordinance was not re-read in Phase 1.
- The Phase 0 infrastructure facts are dated observations and were not re-audited.
- Media and licensing for stories, artworks and music remain a Phase 4 task.
- Temporary tooling lives only in `/private/tmp`.

## 10. File manifest (refreshed last, after all final changes; this report excluded from its own hash)

Status is relative to the pre-round-4 snapshot `/private/tmp/teka-phase1-audit/before_round4/`. The final evidence-closure session changed only three files: the independent JSON, its provenance note and this report. All source, data, QA and calendar files are unchanged by it, and the counts stay 35/35 (Codex) and 57/57 (Claude).

<!-- MANIFEST -->
| File | Round-4 status | Bytes | SHA-256 |
|---|---|---|---|
| `PROJECT_CONTEXT.md` | Edited (v2.3: status, EVAR baseline line) | 13264 | `e476badac2a8c9d9e7a29ca643e5b3cf13f8f241a575f2bba218fa3bf23da6c0` |
| `CODEX_KICKOFF_PROMPT.md` | Unchanged | 12902 | `090b8379427cbe29eced396191d17f8cd064cb0ef018857803872884687df24c` |
| `docs/pedagogy/ANNUAL_PROGRESSION_2026_2027.md` | Head §8 edited + regenerated tables (EVAR crosswalk) | 33469 | `e06d83302dc08ffc96dae57972a382bd13436f0bfd5f16d0fd9cb018cd64321b` |
| `docs/pedagogy/CODEX_INDEPENDENT_REVIEW.json` | Replaced (closure session): byte-identical copy of Codex's final independent run (35/35, corrected limitation text) | 8813 | `96df2011a684b8d69af027701042672dd94b1fd6392bb76d64f91c535a9b74c5` |
| `docs/pedagogy/CODEX_INDEPENDENT_REVIEW_PROVENANCE.md` | **New**; updated in the closure session (current checker/output hashes, completed Codex run) | 2879 | `38bf9dd7177f7709d1d5b5b449fab41b3333578785038d186ccbb06bb9e63fc5` |
| `docs/pedagogy/COVERAGE_MATRIX_2026_2027.csv` | **Changed: exactly 4 rows, 6 appended ids** | 223997 | `471dc6be4fdcb0f19bf46bbbc8fe2d56389cb0fcf8fac3951a0f17b8086bf058` |
| `docs/pedagogy/DAILY_LESSON_SPECIFICATION.md` | Edited (§1 rule 7: 14 dates; §7 EVAR) | 19434 | `c028235668fbc74bd4423c4f6c18d178621c2e3b7abde0bf686cd17df73bbc3c` |
| `docs/pedagogy/GS_COMPETENCY_FRAMEWORK.md` | Regenerated (4 schedule lines) | 382544 | `d5374b32756f5ffd29ac259fb862f000cab562e68017d52a9e1fe0159649a27c` |
| `docs/pedagogy/GS_READINESS_BRIDGE.md` | Unchanged | 328041 | `c6e81e5283464f68c669e519d751dd8e62b67c85e2a1a32f1cee9a83b142a7fe` |
| `docs/pedagogy/LANGUAGE_TRANSITION.md` | Unchanged | 13500 | `ae4cc0716b1b9837e68ab8555176f21444c162d080227f2f5d47a3685bd640fa` |
| `docs/pedagogy/LATE_START_CATCH_UP.md` | Unchanged | 23176 | `e22532ae4dc5302b63283b14ce05427c3ce48f431f5edf2a6271dd6da6a7de25` |
| `docs/pedagogy/MONTHLY_APPROVAL_PROTOCOL.md` | Unchanged | 7382 | `0f92d5fbb8d4968bbb92d8b5e00f30545c2113023d1d0304a5cf41dc13b80a9f` |
| `docs/pedagogy/PS_COMPETENCY_FRAMEWORK.md` | Regenerated (2 schedule lines) | 250272 | `ada8be4421d1088916747f8070894b95094cbfb03429cc7906e0a24d104bcf32` |
| `docs/pedagogy/QA_EVIDENCE_PHASE1.json` | Regenerated (57/57, strengthened EVAR checks) | 71870 | `325bf023dac85344bfbe05f865e4410304454b4feb7ee33d4490c2c67824eead` |
| `docs/pedagogy/README.md` | Edited (status, provenance entry, EVAR check wording) | 8132 | `3987475a87fa9f7af3c0c591f716fb9242571f17c3b4fdd63af0a2a1184327cd` |
| `docs/pedagogy/SOURCES.md` | Unchanged | 9591 | `e17eeefd3535eedd379e940a0c0c0dbc27d59d7d5bb5d8d972911cde42c99551` |
| `docs/pedagogy/SOURCE_OBJECTIVE_INVENTORY.md` | Regenerated (EVAR requirements row) | 26159 | `e80e86a493711ea5cc50b92ed68216516efc47f73678ed56ec29007f4892aa20` |
| `docs/pedagogy/calendar_2026_2027.csv` | **Unchanged** (byte-identical) | 23030 | `832fab4802f16005c83c5910544ab0d84c964643ef53a51eacd3c55e3a3b6651` |
| `docs/pedagogy/competencies.json` | Regenerated (6 record schedules only) | 1446511 | `4d6d52c4dc3a1832103abb8ac86856f6b3269d3954b5c5acad43c0e090c557ac` |
| `TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md` | Rewritten in round 4; targeted closure edits (this file; excluded from its own hash) | - | - |

Temporary generator edits, all under `/private/tmp/teka-phase1-audit/tools/gen/`:
- edited: `build.py` (`EVAR_ALL_NOTIONS`, `apply_evar_all_notions`, planning-note sentence, build meta), `validate.py` (two EVAR checks strengthened in place), `gen_md.py` (crosswalk, inventory row), `annual_head.md` (§8);
- new helpers: `snapshot4.py`, `cmp4.py`, `inspect_evar4.py`, `chk_diff4.py`, `init4.py`, `copy_codex_review4.py`, `manifest4.py`, `verify_manifest4.py`.

Claude never edited the Codex checker `independent_review.py`. Codex later corrected its own limitation text in it and reran it (provenance note).

## 11. Scope and stop point

Not done, by design:
- no application code or dependencies;
- no Git operations, Docker, SSH, cloud, production or infrastructure actions;
- no network fetch in the Claude Code CLI implementation and final-correction sessions (they worked only from local files);
- no daily or monthly lesson content (the crosswalk is planning only);
- no Phase 2 work.

Source research is a separate matter. As supervisor, Codex did read-only source research in Phase 1: it verified and downloaded the official public curriculum and EVAR sources (pinned hashes in `SOURCES.md` and the independent review). That research was read-only and touched no project infrastructure. No fresh infrastructure audit and no production action took place in Phase 1.

**Recommendation for the next phase.** Once the owner has reviewed and accepted Phase 1 and authorised the next phase, we recommend **Phase 2 product design** on this pedagogical baseline: French parent flows, mobile and desktop prototypes, and an accessibility and visual review. This report does not start or authorise Phase 2, and no monthly lessons are authored now. **The immediate next action is the owner's review of Phase 1.** No other process gate is added.

Phase 1 stops here, pending owner review. Phase 2 is not authorised.
