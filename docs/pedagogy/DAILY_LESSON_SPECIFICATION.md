# Daily Lesson Specification (reusable schema - not an authored lesson)

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** This document specifies what every future daily lesson must contain. It contains **no actual lesson**; the template in §11 uses placeholders only. Lessons are authored later, one approved month at a time (`MONTHLY_APPROVAL_PROTOCOL.md`).

## 1. Principles

1. One lesson per level per eligible date (213 per level). Lesson identity = `(academic_year, level, date)`; the dated plan never shifts (`LATE_START_CATCH_UP.md`).
2. The lesson implements exactly the `focus_ids`, `review_ids` and `observe_ids` of its row in `COVERAGE_MATRIX_2026_2027.csv`. Changing them requires a matrix revision reviewed like content.
3. About **45 minutes of flexible family engagement** (a nominal budget, never a demand). For PS, **all** focused adult guidance - rituals, guided micro-blocks and story guidance together - totals only **10-15 minutes**, in short blocks separated by play, movement and rest. GS uses **3-4 main activities (blocks) in total**, adjusted for fatigue.
4. **French by default.** Lesson goals, instructions, dialogue and child-facing text are written in French. English appears only as selective parent support (a flagged glossary or one-line note) and, during the session, as brief comprehension, safety or comfort support; the child may always answer in English or mixed language (`LANGUAGE_TRANSITION.md`).
5. Real-world, hands-on, play-based activity with ordinary household materials; the screen is for the parent's guidance, not for the child.
6. Teka supplements school. It does not reproduce school hours, the daily 30-45 minutes of school physical education, class-group activities or official assessment.
7. **Competency tags are not activities.** A matrix row lists *tags* (focus, revisit, observe, readiness check). One well-chosen activity normally serves several tags at once (e.g. a shop game can carry a counting focus, a vocabulary revisit and a syntax frame). A lesson never turns each tag into a separate exercise or checklist item. Even on the busiest GS days (up to 8 integrated tags on 14 dates; daily caps 3 focus / 3 revisit / 2 observe), the session still has only 3-4 main activities inside the nominal 45 minutes, with the usual optional exits. Each session has **at most 1-2 observation priorities**; other tags are practised without formal recording. If a monthly author finds a day's tags cannot be integrated naturally, the matrix is revised (reviewed like content) instead of overloading the child.
8. **Spacing applies only to planned formal checkpoints.** The matrix keeps at least 7 calendar days between the dated checkpoints (focus/revisit/observe) of a target. This does not forbid daily reuse of vocabulary, immediate modelling, review or short repetitions inside a session. Parents may record a **spontaneous observation at any time**, with its actual date, including the same or the next day after a focus or another observation (§6); no rule blocks an earlier real observation or the recording of a child's completion.

## 2. Time models

The two examples below are **nominal 45-minute budgets** whose numbers add up. They are planning shapes, not dated lessons; a real session may be shorter and may end at any point (§8).

### PS (about 3 years old)

| Segment | Kind | Example (min) | Allowed range (min) | Content |
|---|---|---|---|---|
| Opening ritual | adult-guided | 2 | 1-2 | Greeting, day word, start signal (`TK-PS-TSP-DUR-02`) |
| Micro-block 1 | adult-guided | 4 | 3-4 | French oral focus (corpus words, syntax frame, rhyme) |
| Free play | child-led | 10 | 8-12 | Child-led play reusing the words; the parent comments in French but does not instruct |
| Movement break | child-led, supervised | 5 | 4-6 | Safe movement game (`SR-MOVE`) |
| Micro-block 2 | adult-guided | 3 | 3-4 | Maths or rotating-domain focus with objects |
| Play / creation | child-led | 12 | 10-14 | Art, construction, sensory or pretend play linked to the theme |
| Rest / snack / drink | rest | 5 | 3-6 | Calm pause; no instruction |
| Story and rhyme | adult-guided | 3 | 3-4 | Daily read-aloud or told story; known comptine |
| Closing ritual | adult-guided | 1 | 1 | "C'est fini", recall one thing, end signal |
| **Total** | | **45** | | |

Adult-guided time in the example = 2 + 4 + 3 + 3 + 1 = **13 minutes**; the allowed ranges for guided segments sum to at most **15 minutes** (2 + 4 + 4 + 4 + 1), so rituals and story guidance are inside the 10-15-minute limit, never added on top. The remaining ~30-32 minutes are play, movement and rest. The **3-4 main activities** of a PS session are micro-block 1, micro-block 2, the play/creation activity and the story; rituals and breaks are not counted as activities.

### GS (about 5 years old)

| Segment | Example (min) | Allowed range (min) | Content |
|---|---|---|---|
| Opening ritual | 3 | 2-3 | Date, plan of the session ("D'abord..., ensuite...") |
| Block 1 | 10 | 8-10 | French oral and written-language main activity |
| Movement break | 4 | 3-4 | Safe movement or song |
| Block 2 | 9 | 7-9 | Mathematics (on days when maths is tagged) or rotating domain |
| Block 3 | 9 | 7-9 | Rotating domain (arts, time/space, living world, physical, EVAR) |
| Story and closing | 6 | 5-6 | Read-aloud with comprehension talk; recall to someone else |
| Transitions / water | 4 | 3-4 | Tidying, drinks, moving between spaces |
| **Total** | **45** | at most 45 | |

The example sums to 3 + 10 + 4 + 9 + 9 + 6 + 4 = 45 minutes, and the maxima of the allowed ranges sum to the same **45 minutes**. **Optional Block 4** (5-6 minutes, creative or physical extension) **replaces** part of this budget instead of adding to it: when it is used, Blocks 2 and 3 are shortened (e.g. 7 + 6 minutes) or Block 3 is replaced, so the four blocks together still fit in the same ~28 minutes and the session stays at about 45 minutes. A GS session therefore has **3-4 main activities in total** (one per block), not 3-4 activities per block. Shorten blocks or drop Block 4 when the child is tired.

## 3. Required lesson fields

| Field | Requirement |
|---|---|
| `lesson_id`, `academic_year`, `level`, `date`, `weekday`, `month`, `period`, `eligible_index` | From `calendar_2026_2027.csv`; the date must be eligible |
| `title_fr` | Short, child-friendly French title |
| `goals` | 1-3 goals written in simple French for the parent (e.g. « Nommer cinq objets de la cuisine »), plus one French child-facing sentence; each goal may carry an optional, flagged one-line English parent note |
| `competency_links` | Exactly the matrix ids, each labelled focus / revisit / observe / readiness check |
| `entry_check` | Prerequisites or entry criteria from `competencies.json` checked in the warm-up |
| `success_indicators` | 2-3 concrete indicators per focus id, derived from the record (not copied verbatim if a more concrete cue fits the activity) |
| `materials` | Ordinary household items, quantities, safety notes, PS choking check (`SR-SMALL`) |
| `preparation` | What the parent prepares, how long it takes (target under 10 minutes) |
| `activity_steps` | **3-4 main activities for the whole session** (PS: two micro-blocks, play/creation, story; GS: one per block), each with duration, French instructions and expected child action; each activity lists which tags it serves (one activity usually serves several tags) |
| `dialogue_slots` | Exact French phrases: what the parent says, asks, likely child answers and how to recast; optional pronunciation hint |
| `english_parent_bridge` | Optional glossary or one-line gist for the parent; flagged as such; may include one brief comprehension/comfort phrase for the child |
| `practice` | How the child repeats or applies the skill in play |
| `embedded_revision` | For each `review_id`, a 1-3 minute revisit woven into one of the main activities (not a separate exercise) |
| `observation` | The session's **1-2 observation priorities** chosen from the `observe_ids` (or a focus id), what to watch, the three-dimension record (`SR-OBS`) and dated note field; any other `observe_id` is carried to a later session |
| `readiness_checks` (GS) | For each bridge id, a short warm-up check. A "not yet seen" result never stops the child from taking part, but it **must** change the plan: the parent uses the easier bridge-level support variant of the dependent activity, or defers the advanced objective to a later date; the advanced objective is not taught unchanged and is not recorded as demonstrated that day |
| `difficulty_variants` | Easier and harder variants. PS variants stay inside the before-4 band. GS easier variants **may** use from-4 readiness-bridge content as support inside the GS session (this is allowed and is not an MS programme); GS harder variants stay inside the from-5 band (no CP content) |
| `printer_free_variant` | Always present; printables are optional |
| `illustrations` | Optional; purpose, description, alt text; generated by Codex only (§9) |
| `audio` | Optional; French pronunciation or rhyme support; licence and verification recorded (§9) |
| `printables` | Optional A4 resources, black-and-white friendly |
| `safety` | Activity-specific notes plus shared-rule codes |
| `fatigue_and_stop` | Signs to watch and what to drop first (§8) |
| `screen_use` | "None required" unless a parent-optional clip is justified (`SR-SCREEN`) |
| `limitations` | School/collective elements not reproduced (`SR-COLL`) |
| `qa` | Reviewer checklist results and content revision hash (protocol) |

## 4. Age-specific expectations

| Aspect | PS | GS |
|---|---|---|
| Adult-guided time | 10-15 min total including rituals and story guidance, blocks of 3-4 min | 3-4 main blocks of 7-10 min inside the 45-minute budget |
| Talk | Gesture-rich, receptive first, short frames | Explanations, retelling, hypotheses, connectors |
| Written language | Name card in capitals, writing-like play, dictation to adult | French letter names, letter-sound values (the compulsory isolated correspondence benchmark exempts plosives; oral articulation of p/b, t/d, k/g and transparent words containing them are allowed), transparent words, cursive, weekly dictation |
| Numbers | Up to 3 (voire 4); rhyme 1-6; numerals only as labels late in year | Up to 10 (voire au-delà); rhyme to 30; numerals 1-10 written; one-step problems |
| Materials | Large items only (`SR-SMALL`): no latex balloons, magnets, button batteries or loose small items such as grains, seeds or beads; sensory fillers only inside fully sealed, adult-checked containers | Small items allowed with supervision but kept away from the PS sibling and counted back afterwards |
| Observation | Brief, during play; non-verbal evidence valid | Includes explanation of strategy where relevant |

## 5. Anti-patterns (rejected at QA)

- Forced phoneme, letter-sound or reading acceleration: no CP-style decoding drills, no reading-level targets; PS stays play and oral language, with no systematic letter-sound instruction; in GS, isolated plosive letter-sound correspondences are not required or drilled (the source exempts them from `TK-GS-LNG-LSN-01` only). Oral articulation and auditory work on p/b, t/d, k/g (`TK-GSB-LNG-PRN-02`, minimal pairs such as poule/boule) and age-appropriate encoding of transparent words that contain plosives are **not** anti-patterns.
- Screen-heavy activities, apps or videos as the core of a block.
- Generic worksheets disguised as play ("colour the right answer" pages as the main activity).
- Translation-led teaching or English-language activities (brief comprehension, safety or comfort support and the child's own English answers are not anti-patterns).
- One exercise or checklist per competency tag; more than 3-4 main activities; optional blocks added on top of the 45-minute budget.
- Long seated periods, timed tests, scores, stars-as-grades or sibling comparisons.
- Copied commercial content, unlicensed images, texts or recordings.
- Unsafe tasks: climbing furniture, swimming or immersion instructions, sharp tools, heat, glass, salt-ice mixtures, small objects for PS.
- EVAR content beyond the official age band or requiring personal or family disclosure (§7).

## 6. Observation record (per observe id)

`date · level · competency id · concept/skill: not yet seen | developing | demonstrated · independence: independent | prompted | modelled · French comprehension: understood | needed model | needed English gist · French production: non-verbal | English/mixed | words | sentence · note (free text, no names)`. Records are immutable once saved; corrections are new records. No photos, audio or video of the child are stored by Teka.

**Planned versus spontaneous observations.** The `observe_ids` of a matrix row are *planned formal checkpoints* and follow the 7-day spacing of §1 rule 8. Independently of them, the parent may record a **spontaneous observation of any competency at any time** (for example during play, the same day as a focus or the day after another observation), dated with the actual date it happened. Spontaneous observations are valid evidence under the same three-dimension scale and evidence-scope rules; the spacing rule never blocks them, and it never blocks marking a lesson or part as completed.

**Context-limited objectives (proxy evidence never counts as attainment).** Some official objectives need a setting Teka cannot provide at home: the aquatic objective (`TK-GS-PHY-EQU-02`), meeting artists and professionals (`TK-GS-ART-SPE-03`, bridge `TK-GSB-ART-SPE-03`) and the class-group/collective elements marked `SR-COLL`. For these, a home observation is recorded as a **preparatory observation** (`evidence_scope: home-preparatory`), for example safety-rule recall or dry-land movement imitation for the aquatic objective. A preparatory observation is never recorded as "demonstrated" for the official objective. The official objective can be marked demonstrated only from evidence in the authentic setting (for example the school's own report or a supervised pool session with qualified staff that the parent witnessed); otherwise it stays "not observable at home". The progression view must show both facts separately: *source coverage* (the objective is traced and prepared) and *attainment* (only from authentic evidence).

## 7. EVAR lesson rules

EVAR moments follow the official preschool objectives only (`SRC-EVAR-2025` PDF pp.10-15). They use albums, puppets and fictional characters; never require the child to talk about their own body, family or feelings; use calm, accurate words chosen by the family in line with the programme; never promise secrecy when safety is at stake; and give the parent a short note on what to do if the child discloses something worrying (seek appropriate local professional help). Three marked "EVAR specific sessions" per level per year are scheduled in the matrix (PS 2026-11-12, 2027-01-28, 2027-05-05; GS 2026-11-26, 2027-02-18, 2027-05-14); as the source requires (EVAR PDF pp.10, 12, 14), together they carry a formal tag for **every** EVAR notion of the level's band (PS 7/7, GS 9/9, all three axes; crosswalk in `ANNUAL_PROGRESSION_2026_2027.md` §11), and the other EVAR touchpoints remain integrated moments spread through the year. The monthly author integrates a session's EVAR tags (up to four related notions) into one or two coherent, age-appropriate activities among the usual 3-4, within the normal time budget; never four separate drills.

## 8. Fatigue, stop and skip guidance

Signs: yawning, rubbing eyes, repeated refusal, silliness escalating, tears, loss of attention. Response: shorten the current step, switch to movement or a song, or end with the closing ritual. Drop order: Block 4 / free extension first, then harder variant, then the second focus; keep the story if the child wants it. A skipped part is recorded as skipped; it is not a failure and creates no "debt" (`LATE_START_CATCH_UP.md`). Never stack a missed lesson onto today's session.

## 9. Media rules

- **Illustrations:** only generated by Codex (project rule). Each needs a purpose, a written description, alt text, cultural relevance (Congolese/African home contexts welcome), no real child likeness, small optimised files suitable for slow connections and A4 printing. Missing images do not block a text-and-object lesson.
- **Audio (optional):** French pronunciation of corpus words, phrases or rhymes; produced only with free local/offline tools or browser speech synthesis with verified pronunciation and redistribution-compatible licences; never paid voice APIs. Traditional rhymes may be public domain but recordings and modern songs are not; licence status is recorded.
- **Printables:** A4, high contrast, black-and-white friendly, optional; a printer-free variant always exists.

## 10. Per-lesson QA checklist (used by the monthly protocol)

1. Matrix ids exactly match; prerequisites/entry checks appropriate.
2. Objective fidelity: activities serve the cited objective and age band; no out-of-band content.
3. French accuracy (spelling, gender, register, phrases natural for a parent to say); goals and instructions in French; English support selective and flagged.
4. Timing adds up to about 45 minutes: PS guided time (rituals + micro-blocks + story) 10-15 min; GS 3-4 main activities in total, optional Block 4 replacing time rather than adding it; breaks present; tags integrated into those activities with at most 1-2 observation priorities.
5. Materials ordinary and safe; shared rules cited; PS choking check.
6. Revision and observation slots present and realistic.
7. Variants stay inside the band; printer-free variant present.
8. Screen use optional and minimal; no worksheet-centred block.
9. EVAR rules respected where applicable.
10. Media present only if useful; licences and alt text recorded; images generated by Codex.

## 11. Skeleton template (placeholders only)

```yaml
lesson_id: TK-LSN-<LEVEL>-<YYYY-MM-DD>
academic_year: 2026-2027
level: <PS|GS>
date: <YYYY-MM-DD>            # must be eligible in calendar_2026_2027.csv
period: <P1..P5>
title_fr: "<titre court>"
goals: [{fr: "<objectif en français>", en_parent_note: "<optional>"}]
competency_links:
  focus: [<ids from matrix>]
  revisit: [<ids>]
  observe: [<ids>]
  readiness_checks: [{id: <GS bridge id>, if_not_yet_seen: "<easier bridge-level variant or deferral>"}]
entry_check: "<from competencies.json>"
materials: [{item: "<household item>", qty: "<n>", safety: "<rule codes>"}]
preparation: {minutes: <n>, steps: ["<step>"]}
blocks:
  - name: "<opening ritual>"
    minutes: <n>
    steps: ["<step>"]
    dialogue: [{parent_fr: "<phrase>", expected_child: "<answer>", recast_fr: "<phrase>"}]
english_parent_bridge: "<optional parent-only note>"
embedded_revision: [{id: <id>, minutes: <n>, how: "<activity>"}]
observation: [{id: <id>, watch_for: "<cue>", record: "SR-OBS three-dimension form", evidence_scope: "<authentic|home-preparatory>"}]   # 1-2 priorities
difficulty_variants: {easier: "<...>", harder: "<within band>"}
printer_free_variant: "<...>"
media: {illustrations: [], audio: [], printables: []}
safety: ["<notes and rule codes>"]
fatigue_and_stop: "<what to drop first>"
screen_use: "none required"
limitations: "<SR-COLL notes>"
qa: {content_revision_sha256: "<hash>", reviewers: [], status: draft}
```
