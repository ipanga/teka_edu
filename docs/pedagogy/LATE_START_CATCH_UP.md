# Late Start and Catch-Up Policy

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** Policy and data rules for Phase 2-4 design; no application code is implied.

## 1. Facts and the worked example

- Academic year: 2026-09-01 to 2027-07-02; 213 eligible dates per level (`calendar_2026_2027.csv`).
- This blueprint is dated **2026-10-25 (a Sunday)**.
- **Each child's actual Teka entry date is UNKNOWN until the owner/parent chooses it.** It is not assumed to be the next day, and the two children may start on different dates. Nothing in this policy depends on a particular entry date.
- **Worked example only:** this document illustrates the arithmetic with an entry on Monday **2026-10-26**. All counts for that example (elapsed eligible dates, targets first scheduled before the entry, readiness checks) are generated from the final coverage matrix and listed in §8; they are not a schedule commitment. For a different entry date the same rules are applied to that date.
- No lesson content exists yet. Lessons will be authored month by month starting with September (`MONTHLY_APPROVAL_PROTOCOL.md`). A date may therefore be on or after the entry date and still have no available lesson until its package is accepted.

## 2. Binding rules

1. **Dated identity is preserved.** Every lesson keeps its scheduled `(level, date)`. Dates are never shifted forward, renumbered or compressed to "start over".
2. **Completion is recorded separately** from the scheduled date: actual completion date(s), parts done, duration, and any revisits are separate records linked to the scheduled lesson.
3. **Elapsed dates are not failures or homework debt.** Nothing is shown as "overdue"; there is no counter of missed lessons and no backlog to clear.
4. **Never stack sessions.** On any day the child does at most one session inside the nominal 45-minute budget. That session is one of:
   - (a) today's dated lesson, if it is available; **or**
   - (b) **one** earlier, already accepted and available lesson **instead of** today's lesson (today's lesson is not done and is not a failure); **or**
   - (c) today's lesson with **one part replaced** by a short catch-up block (PS 3-5 minutes, GS 5-10 minutes) taken from an earlier available lesson or competency, within the same budget.
   Never two sessions, never an obligation on weekends or holidays.
5. **Current dated lessons are not required.** If today's lesson is not available (its monthly package is not yet accepted), the parent may use option (b) or simply play in French; nothing is recorded as missed.
6. **Publication gates still apply to backdated lessons.** Earlier-dated lessons are shown only after their monthly package is accepted by the owner; "backdated" does not mean "pre-approved", and catch-up never bypasses the monthly gate.

## 3. Status facets (independent badges, never merged)

A date's status is a set of **independent facets**, so that no fact is lost (for example a date can be both *before the child's entry* and *unpublished*).

| Facet | Values | Depends on |
|---|---|---|
| Calendar eligibility | `eligible` / `excluded_weekend` / `excluded_legal_holiday` | Calendar rule only |
| Child entry timing | `before_entry` (elapsed before this child's entry) / `on_or_after_entry` / `entry_not_set` | The child's `teka_start_date` (nullable) |
| Content availability | `not_authored` / `in_review` / `accepted_not_visible` (owner narrowed visibility) / `available` / `superseded` | Monthly package state |
| Participation / completion | `not_started` / `done_on_date` / `done_later` (date recorded) / `partially_done` (skipped parts listed) / `skipped_by_choice` / `missed` (informational only: available, on or after entry, date passed, not done) | Completion records |
| Revisit | number of later revisit records (lesson or competency) | Revisit records |

Examples: 2026-09-15 for a child entering 2026-10-26, before any September package is accepted = `eligible` + `before_entry` + `not_authored` + `not_started`. A Saturday = `excluded_weekend` (no lesson exists; other facets empty). None of these combinations counts as a failure, and `missed` never triggers reminder pressure. Excluded, unavailable/unpublished, before-entry and missed must never be merged in the data model or the UI.

## 4. Entry observation after a late start (embedded, not a test)

During roughly the first two weeks after the child's actual entry, whichever session the parent uses (§2 rule 4), its warm-up includes **at most two** short entry checks (about 2-3 minutes each), drawn from the priority lists in §8. They use each record's observable indicators and the three-dimension record (`SR-OBS`), and also note the child's French comprehension and production, which establishes the actual French baseline (`LANGUAGE_TRANSITION.md` §2 and §4). The result guides which earlier items are chosen for catch-up; it never blocks the session.

**The GS readiness-bridge list is a priority bank, not a two-week requirement.** With at most two checks per day, about ten entry days allow at most about twenty checks, far fewer than the bridges listed in §8. The parent therefore picks at most two relevant checks per day, starting with bridges whose dependent GS targets have the earliest upcoming touchpoints, and defers the rest until they are needed (just before the dependent target's next scheduled touchpoint). A bridge already shown in ordinary play does not need a separate check.

## 5. Prioritisation for catch-up

Order of priority for earlier-dated content (computed per child by the app later):

1. **Prerequisites of targets introduced soon** (dependents scheduled within the next three weeks).
2. **French access:** daily routines, corpus words, rhymes and story vocabulary, because every domain depends on understanding French instructions.
3. **Mathematics foundations** (counting rhyme, small quantities, comparison).
4. Other domains in the order of their next scheduled touchpoint.

Constraints: at most one catch-up item per day (option b or c of §2 rule 4); an item already due as a revisit in the current lesson is not duplicated; EVAR catch-up only through integrated, album-based moments; physical activities only if the child has energy left; catch-up content only from accepted, available packages.

Many early targets are revisited anyway after the entry because the spiral plan revisits every target several times (the last column of the tables shows the next scheduled touchpoint after the worked-example entry). Catch-up therefore mainly brings forward a short introduction before that touchpoint.

## 6. Language support after a late start

The English-support step is chosen from what the parent observes in the first sessions, not from the calendar period (`LANGUAGE_TRANSITION.md` §4). Staying longer on a supported step after a late start is normal and is not recorded as regression.

## 7. Data requirements for later phases (design notes, not implementation)

- `lesson_day(academic_year, level, local_date)` unique; facets are derived, never overwritten by completion.
- `lesson_completion(child_profile, lesson_day, completed_on, parts, minutes, used_instead_of_date, note)` - many per lesson allowed; `used_instead_of_date` records option (b) of §2 rule 4.
- `child_observation` immutable, linked to competency id, optional lesson day and `evidence_scope` (`authentic` / `home-preparatory`), dated with the actual observation date. Spontaneous observations can be recorded on any date, including the same or the next day as another touchpoint; the 7-day spacing applies only to planned formal matrix checkpoints and must never block a real observation or a completion record.
- Per-child `teka_start_date` is **nullable and owner-chosen**; there is no default date. While it is null, the "child entry timing" facet is `entry_not_set` and no date is marked `before_entry`.
- Catch-up queue is computed from the coverage matrix, prerequisites, observations and package availability; it is a suggestion list, not a task list.

## 8. Generated priority lists (worked example: entry on 2026-10-26)

<!-- GENERATED:CATCHUP -->

#### Worked-example summary (generated from the final matrix)

| Fact (entry on 2026-10-26, illustrative) | Value |
|---|---|
| Eligible dates per level before the entry | 39 (2026-09: 22, 2026-10: 17; 2026-09-01 to 2026-10-23) |
| PS targets with first focus before the entry | 40 of 123 |
| GS targets with first focus before the entry | 41 of 173 |
| GS readiness-check tags scheduled before the entry | 55 tags on 32 dates |
| Distinct GS readiness bridges first checked before the entry | 54 |
| Entry-check capacity in about 10 entry days at most 2 checks/day | about 20 checks (so the bridge list below is a priority bank, not a two-week requirement) |

### PS: targets first scheduled before 2026-10-26 (40), ordered by catch-up priority

| Priority | Id | Label | Domain | Scheduled first focus | Dependents (same level) | Earliest dependent focus on/after 2026-10-26 | Next scheduled touchpoint on/after 2026-10-26 |
|---|---|---|---|---|---|---|---|
| 1 | `TK-PS-PHY-EXP-01` | Movement as a means of expression | PHY | 2026-09-29 | 4 | 2026-10-26 | 2026-10-29 |
| 2 | `TK-PS-LNG-PHE-01` | Listen and identify sounds | LNG | 2026-09-07 | 3 | 2026-10-29 | 2026-11-04 |
| 3 | `TK-PS-TSP-TRP-02` | Main moments of the day | TSP | 2026-10-16 | 2 | 2026-10-30 | 2026-10-28 |
| 4 | `TK-PS-LNG-VOC-01` | Word corpora (2 per period) | LNG | 2026-09-01 | 4 | 2026-11-09 | 2026-10-29 |
| 5 | `TK-PS-MTH-FRM-01` | Recognise, sort, classify by shape | MTH | 2026-09-04 | 1 | 2026-11-11 | 2026-11-02 |
| 6 | `TK-PS-PHY-DEP-02` | Run in varied, coordinated ways | PHY | 2026-09-15 | 3 | 2026-11-12 | 2026-11-17 |
| 7 | `TK-PS-TSP-TRP-01` | First time markers | TSP | 2026-09-08 | 3 | 2026-11-13 | 2026-11-10 |
| 8 | `TK-PS-ART-DES-01` | Draw to develop motor skill | ART | 2026-09-07 | 1 | 2026-11-16 | 2026-11-05 |
| 9 | `TK-PS-EVR-CRP-03` | EVAR: develop self-knowledge | EVR | 2026-09-10 | 3 | 2026-11-17 | 2026-11-12 |
| 10 | `TK-PS-LNG-DIS-04` | Join a memorised rhyme | LNG | 2026-09-04 | 5 | 2026-11-18 | 2026-11-03 |
| 11 | `TK-PS-TSP-EXS-07` | First spatial markers (words) | TSP | 2026-10-13 | 5 | 2026-11-19 | 2026-11-12 |
| 12 | `TK-PS-LNG-GES-01` | Gross/fine motor and graphic play | LNG | 2026-09-09 | 4 | 2026-11-23 | 2026-10-27 |
| 13 | `TK-PS-VIV-COR-01` | Name and represent some body parts | VIV | 2026-09-09 | 2 | 2026-11-25 | 2026-11-06 |
| 14 | `TK-PS-PHY-EQU-01` | New balances through varied movement | PHY | 2026-09-22 | 1 | 2026-11-26 | 2026-11-24 |
| 15 | `TK-PS-ART-VOL-01` | Explore tools and their effects | ART | 2026-09-17 | 2 | 2026-11-30 | 2026-11-19 |
| 16 | `TK-PS-ART-INS-01` | Explore sounds of body, objects, instruments | ART | 2026-10-01 | 2 | 2026-12-07 | 2026-11-02 |
| 17 | `TK-PS-ART-VOX-01` | Go beyond everyday use of voice | ART | 2026-09-24 | 1 | 2026-12-07 | 2026-10-26 |
| 18 | `TK-PS-MTH-QTY-03` | Count a collection up to 3 (maybe 4) | MTH | 2026-09-09 | 4 | 2026-12-09 | 2026-10-26 |
| 19 | `TK-PS-MTH-QTY-09` | Counting rhyme 1 to 6 | MTH | 2026-09-03 | 2 | 2026-12-09 | 2026-10-30 |
| 20 | `TK-PS-LNG-DIS-02` | Say what I am doing | LNG | 2026-09-10 | 5 | 2026-12-11 | 2026-10-28 |
| 21 | `TK-PS-TSP-EXS-01` | Simple constructions with pieces | TSP | 2026-10-02 | 4 | 2026-12-11 | 2026-11-03 |
| 22 | `TK-PS-LNG-SYN-01` | Pronouns il/elle, later je | LNG | 2026-09-02 | 3 | 2026-12-11 | 2026-11-04 |
| 23 | `TK-PS-LNG-CMP-02` | Understand everyday-routine stories | LNG | 2026-09-14 | 2 | 2026-12-21 | 2026-11-06 |
| 24 | `TK-PS-VIV-OBJ-03` | Use objects, know name and function | VIV | 2026-10-21 | 2 | 2026-12-23 | 2026-11-02 |
| 25 | `TK-PS-MTH-QTY-04` | Make a collection of a given size (to 3/4) | MTH | 2026-09-11 | 3 | 2026-12-28 | 2026-11-09 |
| 26 | `TK-PS-MTH-MOT-02` | Reproduce a repeating pattern identically | MTH | 2026-09-08 | 1 | 2027-01-08 | 2026-11-09 |
| 27 | `TK-PS-LNG-CMP-01` | Name and find a story character | LNG | 2026-09-08 | 4 | 2027-01-21 | 2026-10-26 |
| 28 | `TK-PS-VIV-COR-03` | Follow simple hygiene rules | VIV | 2026-09-16 | 1 | 2027-01-28 | 2026-11-18 |
| 29 | `TK-PS-EVR-CRP-01` | EVAR: name body parts | EVR | 2026-10-20 | 1 | 2027-01-28 | 2026-10-30 |
| 30 | `TK-PS-TSP-DUR-01` | Wait before getting what one wants | TSP | 2026-09-18 | 1 | 2027-01-29 | 2026-11-20 |
| 31 | `TK-PS-ART-IMG-01` | Look attentively and identify visual elements | ART | 2026-10-15 | 1 | 2027-02-01 | 2026-10-27 |
| 32 | `TK-PS-LNG-DIS-01` | Initiate verbal contact | LNG | 2026-09-03 | 1 | - | 2026-11-05 |
| 33 | `TK-PS-LNG-PHM-02` | Short rhymes with close sounds | LNG | 2026-09-11 | 0 | - | 2026-10-30 |
| 34 | `TK-PS-MTH-QTY-05` | Compare quantities | MTH | 2026-09-02 | 0 | - | 2026-10-28 |
| 35 | `TK-PS-PHY-DEP-01` | Handle and throw objects variously | PHY | 2026-09-03 | 0 | - | 2026-11-03 |
| 36 | `TK-PS-PHY-COO-03` | Enjoy playing respectfully by rules | PHY | 2026-10-06 | 0 | - | 2026-11-05 |
| 37 | `TK-PS-ART-VOX-03` | Say or sing at least five rhymes | ART | 2026-10-22 | 0 | - | 2026-11-03 |
| 38 | `TK-PS-TSP-DUR-02` | Spot the start and end of an activity | TSP | 2026-09-25 | 0 | - | 2026-10-27 |
| 39 | `TK-PS-TSP-EXS-03` | Handle bulky objects | TSP | 2026-10-09 | 0 | - | 2026-11-10 |
| 40 | `TK-PS-TSP-EXS-04` | Orient a book or written support | TSP | 2026-10-23 | 0 | - | 2026-11-04 |

### GS: targets first scheduled before 2026-10-26 (41), ordered by catch-up priority

| Priority | Id | Label | Domain | Scheduled first focus | Dependents (same level) | Earliest dependent focus on/after 2026-10-26 | Next scheduled touchpoint on/after 2026-10-26 |
|---|---|---|---|---|---|---|---|
| 1 | `TK-GS-LNG-CMP-01` | Archetypal characters | LNG | 2026-09-15 | 4 | 2026-10-26 | 2026-11-16 |
| 2 | `TK-GS-MTH-QTY-12` | Counting rhyme to 30, from any number, back from 10, by twos | MTH | 2026-09-11 | 2 | 2026-10-27 | 2026-11-09 |
| 3 | `TK-GS-TSP-TRP-01` | Place an event in the week | TSP | 2026-09-11 | 2 | 2026-10-27 | 2026-11-06 |
| 4 | `TK-GS-LNG-PHM-01` | Syllable operations | LNG | 2026-09-10 | 3 | 2026-10-28 | 2026-10-27 |
| 5 | `TK-GS-EVR-CRP-01` | EVAR: identify own and others' emotions and feelings | EVR | 2026-09-15 | 5 | 2026-10-29 | 2026-11-12 |
| 6 | `TK-GS-MTH-QTY-04` | Count a collection up to 10+ | MTH | 2026-10-23 | 4 | 2026-10-30 | 2026-11-03 |
| 7 | `TK-GS-LNG-VOC-01` | Word corpora (3 per period) | LNG | 2026-09-03 | 1 | 2026-11-24 | 2026-10-30 |
| 8 | `TK-GS-PHY-DEP-02` | Run for longer without stopping | PHY | 2026-09-17 | 1 | 2026-11-26 | 2026-11-12 |
| 9 | `TK-GS-MTH-QTY-10` | Quantity, number name, numeral (to 10+) | MTH | 2026-09-10 | 2 | 2026-11-27 | 2026-11-04 |
| 10 | `TK-GS-VIV-OBJ-06` | Identify and prevent risks of objects | VIV | 2026-09-30 | 1 | 2026-11-27 | 2026-10-28 |
| 11 | `TK-GS-MTH-RNG-01` | Rank of an object (to 10) | MTH | 2026-09-15 | 1 | 2026-12-01 | 2026-11-11 |
| 12 | `TK-GS-LNG-DIS-03` | Converse and reformulate when not understood | LNG | 2026-09-08 | 2 | 2026-12-03 | 2026-11-03 |
| 13 | `TK-GS-LNG-PHE-01` | Use the sound possibilities of the voice | LNG | 2026-09-09 | 2 | 2026-12-04 | 2026-10-26 |
| 14 | `TK-GS-VIV-COR-01` | Joints and limb segments | VIV | 2026-09-25 | 2 | 2026-12-04 | 2026-11-25 |
| 15 | `TK-GS-ART-DES-01` | Draw from a model | ART | 2026-09-10 | 2 | 2026-12-07 | 2026-11-05 |
| 16 | `TK-GS-LNG-LNM-01` | Names of all alphabet letters | LNG | 2026-09-11 | 3 | 2026-12-08 | 2026-11-10 |
| 17 | `TK-GS-ART-VOX-03` | Say or sing at least ten rhymes/songs | ART | 2026-10-01 | 1 | 2026-12-10 | 2026-10-29 |
| 18 | `TK-GS-TSP-ENV-01` | Nearby spaces and their uses | TSP | 2026-10-09 | 3 | 2026-12-11 | 2026-11-06 |
| 19 | `TK-GS-LNG-DIV-01` | Games in another language | LNG | 2026-09-14 | 1 | 2026-12-16 | 2026-11-09 |
| 20 | `TK-GS-LNG-GES-01` | Pencil grip and four joints | LNG | 2026-09-16 | 2 | 2026-12-23 | 2026-11-13 |
| 21 | `TK-GS-PHY-EQU-03` | Respect safety rules for self and others | PHY | 2026-09-29 | 1 | 2027-01-14 | 2026-10-27 |
| 22 | `TK-GS-TSP-CHR-01` | Order steps of a process or event | TSP | 2026-09-18 | 3 | 2027-01-15 | 2026-11-17 |
| 23 | `TK-GS-VIV-ANI-02` | Life stages of an animal or plant | VIV | 2026-09-23 | 1 | 2027-01-15 | 2026-11-20 |
| 24 | `TK-GS-MTH-FRM-02` | Sort/classify plane shapes regardless of colour, size, orientation | MTH | 2026-10-16 | 1 | 2027-01-18 | 2026-10-27 |
| 25 | `TK-GS-ART-GRA-01` | Transform motifs and observe effects | ART | 2026-09-21 | 1 | 2027-01-18 | 2026-11-16 |
| 26 | `TK-GS-TSP-DUR-01` | Use adult cues to organise activity in a time limit | TSP | 2026-09-25 | 2 | 2027-01-19 | 2026-11-24 |
| 27 | `TK-GS-LNG-DIS-01` | Describe someone else's action | LNG | 2026-09-07 | 1 | 2027-01-22 | 2026-10-29 |
| 28 | `TK-GS-TSP-EXS-01` | Complex assemblies | TSP | 2026-10-02 | 1 | 2027-01-22 | 2026-10-30 |
| 29 | `TK-GS-ART-INS-01` | Link between sound and gesture | ART | 2026-10-08 | 1 | 2027-01-25 | 2026-11-05 |
| 30 | `TK-GS-PHY-DEP-01` | Throw far and accurately | PHY | 2026-09-08 | 1 | 2027-02-02 | 2026-11-03 |
| 31 | `TK-GS-LNG-ORE-03` | Follow the text while the adult re-reads | LNG | 2026-10-21 | 1 | 2027-02-26 | 2026-10-30 |
| 32 | `TK-GS-MTH-QTY-02` | One more / one less -> next / previous number | MTH | 2026-09-07 | 1 | 2027-03-01 | 2026-10-30 |
| 33 | `TK-GS-MTH-QTY-03` | Enumeration strategies (each once) | MTH | 2026-09-08 | 1 | - | 2026-11-02 |
| 34 | `TK-GS-LNG-SYN-01` | Pronouns nous / vous | LNG | 2026-09-04 | 0 | - | 2026-11-02 |
| 35 | `TK-GS-LNG-PHM-02` | Rhymes and assonances | LNG | 2026-10-22 | 0 | - | 2026-11-02 |
| 36 | `TK-GS-MTH-QTY-01` | Quantity independent of objects/layout (to 10+) | MTH | 2026-09-04 | 0 | - | 2026-10-28 |
| 37 | `TK-GS-PHY-EQU-01` | Balances combining actions | PHY | 2026-09-22 | 0 | - | 2026-11-19 |
| 38 | `TK-GS-ART-VOX-01` | Vocal inventiveness | ART | 2026-09-24 | 0 | - | 2026-11-23 |
| 39 | `TK-GS-ART-ECO-01` | Translate music into drawing | ART | 2026-10-15 | 0 | - | 2026-10-26 |
| 40 | `TK-GS-VIV-ANI-01` | Specific morphological features of a species | VIV | 2026-09-09 | 0 | - | 2026-11-06 |
| 41 | `TK-GS-VIV-MAT-04` | Act autonomously for the environment | VIV | 2026-10-14 | 0 | - | 2026-10-26 |

### GS: readiness-bridge priority bank - bridges first checked before 2026-10-26 (54)

A **priority bank**, not a completion list: pick at most 2 relevant checks per day from the top, and defer the rest until just before the dependent target's next touchpoint. A "not yet seen" result leads to the easier bridge-level variant or deferral of the dependent objective, never to exclusion from the session.

| Rank | Bridge id | Label | Dependent GS targets | Earliest dependent touchpoint on/after 2026-10-26 |
|---|---|---|---|---|
| 1 | `TK-GSB-ART-ECO-01` | Music into movement and words | 1 | 2026-10-26 |
| 2 | `TK-GSB-ART-PRA-02` | Simple roles (from 4) | 1 | 2026-10-26 |
| 3 | `TK-GSB-LNG-PHE-01` | Voice and onomatopoeia to explore sounds | 1 | 2026-10-26 |
| 4 | `TK-GSB-VIV-OBJ-04` | Eco-gestures shown by the adult | 1 | 2026-10-26 |
| 5 | `TK-GSB-LNG-PHM-02` | Manipulate syllables (add, delete, permute...) | 1 | 2026-10-27 |
| 6 | `TK-GSB-MTH-FRM-01` | Recognise and classify solids and plane shapes | 2 | 2026-10-27 |
| 7 | `TK-GSB-PHY-EQU-02` | Why safety rules matter | 1 | 2026-10-27 |
| 8 | `TK-GSB-MTH-QTY-01` | Quantity independent of layout (to 6) | 1 | 2026-10-28 |
| 9 | `TK-GSB-VIV-OBJ-02` | Choose tools for a technical action | 2 | 2026-10-28 |
| 10 | `TK-GSB-ART-VOX-03` | At least eight rhymes/songs | 1 | 2026-10-29 |
| 11 | `TK-GSB-LNG-DIS-02` | Say how one did or will do | 2 | 2026-10-29 |
| 12 | `TK-GSB-LNG-ORE-01` | Same text read = same words | 1 | 2026-10-30 |
| 13 | `TK-GSB-LNG-ORE-03` | Dictation to the adult: propose, stabilise, memorise | 1 | 2026-10-30 |
| 14 | `TK-GSB-LNG-ORE-05` | Reading direction left-right, top-bottom | 2 | 2026-10-30 |
| 15 | `TK-GSB-LNG-VOC-01` | From-4 corpora (environment, projects, stories) | 1 | 2026-10-30 |
| 16 | `TK-GSB-MTH-QTY-02` | One more -> next number (to 6) | 1 | 2026-10-30 |
| 17 | `TK-GSB-TSP-EXS-01` | Constructions under a constraint | 1 | 2026-10-30 |
| 18 | `TK-GSB-LNG-PHM-03` | Short rhymes with close phonemes | 1 | 2026-11-02 |
| 19 | `TK-GSB-LNG-SYN-01` | Pronouns tu, on | 1 | 2026-11-02 |
| 20 | `TK-GSB-MTH-QTY-03` | Visit each element once | 1 | 2026-11-02 |
| 21 | `TK-GSB-LNG-DIS-04` | Stay on topic in exchanges | 1 | 2026-11-03 |
| 22 | `TK-GSB-MTH-QTY-04` | Count to 6 | 1 | 2026-11-03 |
| 23 | `TK-GSB-PHY-DEP-01` | Throw far with coordination | 1 | 2026-11-03 |
| 24 | `TK-GSB-MTH-QTY-09` | Quantity, name, numeral (to 6) | 1 | 2026-11-04 |
| 25 | `TK-GSB-ART-DES-02` | Draw with intent to represent (from 4) | 2 | 2026-11-05 |
| 26 | `TK-GSB-ART-INS-02` | Adapt gesture to produce a requested sound | 1 | 2026-11-05 |
| 27 | `TK-GSB-TSP-ENV-01` | Characterise the nearby outdoor environment | 1 | 2026-11-06 |
| 28 | `TK-GSB-TSP-TRP-01` | Say the moment of the day | 1 | 2026-11-06 |
| 29 | `TK-GSB-TSP-TRP-02` | Reference days in the week | 1 | 2026-11-06 |
| 30 | `TK-GSB-TSP-TRP-03` | The week has seven days | 1 | 2026-11-06 |
| 31 | `TK-GSB-VIV-ANI-03` | Modes of movement and habitats | 1 | 2026-11-06 |
| 32 | `TK-GSB-LNG-DIS-03` | Say a short memorised text | 1 | 2026-11-09 |
| 33 | `TK-GSB-MTH-QTY-11` | Counting rhyme 1 to 12 | 1 | 2026-11-09 |
| 34 | `TK-GSB-EVR-CRP-03` | EVAR from 4: four basic emotions | 2 | 2026-11-10 |
| 35 | `TK-GSB-LNG-LNM-01` | Name letters of own first name and known words | 1 | 2026-11-10 |
| 36 | `TK-GSB-MTH-RNG-01` | Notion of rank (to 6) | 1 | 2026-11-11 |
| 37 | `TK-GSB-EVR-REL-02` | EVAR from 4: a trusted adult | 1 | 2026-11-12 |
| 38 | `TK-GSB-EVR-REL-03` | EVAR from 4: identify a trusted adult | 1 | 2026-11-12 |
| 39 | `TK-GSB-PHY-DEP-02` | Run fast in a straight line | 1 | 2026-11-12 |
| 40 | `TK-GSB-LNG-GES-01` | Posture for writing | 1 | 2026-11-13 |
| 41 | `TK-GSB-LNG-GES-02` | Grip and not lifting the pen | 1 | 2026-11-13 |
| 42 | `TK-GSB-LNG-GES-03` | Coordinate the four joints | 1 | 2026-11-13 |
| 43 | `TK-GSB-ART-GRA-02` | Spot graphic patterns in the environment (from 4) | 1 | 2026-11-16 |
| 44 | `TK-GSB-ART-GRA-03` | Reproduce and create more elaborate motifs | 1 | 2026-11-16 |
| 45 | `TK-GSB-LNG-CMP-01` | Main and secondary characters | 2 | 2026-11-16 |
| 46 | `TK-GSB-TSP-CHR-01` | Retell the chronology of a simple story | 1 | 2026-11-17 |
| 47 | `TK-GSB-TSP-CHR-02` | Relate an action with first connectors | 1 | 2026-11-17 |
| 48 | `TK-GSB-PHY-EQU-01` | Balance with loss of usual cues | 1 | 2026-11-19 |
| 49 | `TK-GSB-VIV-ANI-01` | Recognise life-cycle stages | 1 | 2026-11-20 |
| 50 | `TK-GSB-ART-VOX-01` | Explore the richness of one's voice | 1 | 2026-11-23 |
| 51 | `TK-GSB-ART-VOX-02` | Sing expressing an emotion | 1 | 2026-11-23 |
| 52 | `TK-GSB-LNG-VOC-02` | From-4 categories, synonyms, polysemy | 1 | 2026-11-24 |
| 53 | `TK-GSB-TSP-DUR-01` | Some durations are stable | 1 | 2026-11-24 |
| 54 | `TK-GSB-VIV-COR-01` | Name the parts of the body (from 4) | 1 | 2026-11-25 |
