# Phase 04: September 2026 curriculum plan

Planning document for lesson production. It contains no lesson content, and nothing here is approved for release. No human or owner has approved this curriculum or any local media. The row-level matrix is [SEPTEMBER-COVERAGE.tsv](SEPTEMBER-COVERAGE.tsv).

## Sources

| Source | Used for |
| --- | --- |
| `drc-calendar-2026-27.csv` (Phase 04 reference set) | eligible dates |
| `TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md` (reference set) | September introductions and ranges per grade |
| `TEKA_EDU_V2_CURRICULUM_MAPPING.md` (reference set) | evidence modes and editorial limits |
| `content/v2/foundations/cycle1-objectives.json`, release `fr-cycle1-2026-2027/v0.2-objectives-draft.1` | authoritative objective IDs |
| `src/shared/contracts/v2/pilot.ts`, `templates.ts` | mechanic names |
| `content/v2/pilot/*.json` | the three existing 3 September pilots |

The objective release is provisional and preschool educator review is pending.

## Dates and batches

September 2026 has 22 eligible dates. They are the same under both vacation policies, with no holiday or vacation exclusion. Each date has one lesson for each of PS, MS and GS, giving 66 rows.

| Batch | Dates (September) | Rows | Per grade |
| --- | --- | --- | --- |
| 1 | 1, 2, 3, 4, 7 | 15 | 5 |
| 2 | 8, 9, 10, 11, 14 | 15 | 5 |
| 3 | 15, 16, 17, 18, 21 | 15 | 5 |
| 4 | 22, 23, 24, 25, 28 | 15 | 5 |
| 5 | 29, 30 | 6 | 2 |

Batch 1 includes the three existing pilots, so it has 12 new lessons. The other batches are all new, for 63 new lessons in total.

## Matrix columns

`grade`, `date`, `batch`, `title` (French working title), `objective_ids`, `domain`, `mechanic`, `learning_intent`, `approval_status`, `proposed_media`, `enrichment_family`, `enrichment_mode`, `enrichment_context`. The file is tab-separated, with one header row, sorted by date and then PS, MS, GS. A row currently names one objective. The pilot contract allows up to six.

`enrichment_family` is `shapes`, `colours`, `logical_sequence`, `illustrated_story`, `sound_awareness` or `none`. `enrichment_mode` is `optional`, `guided` or `none`. See [Enrichment exposure](#enrichment-exposure).

## Objectives and progression

Only objectives introduced in 2026-09 with evidence mode O or P are assigned. Every such objective appears at least once.

| Family | PS | MS | GS | September focus |
| --- | --- | --- | --- | --- |
| `LAN.VOC` | .01, .02 | .01, .02 | .01, .02 | PS objects, actions, colours, parts; MS themed descriptions and attributes; GS precise verbs, categories, context |
| `LAN.SYN` | .01, .02 (P) | .01, .02 (P) | .01, .02 (P) | PS one-step cues; MS longer clauses; GS order, connectors, pronouns |
| `MAT.CARD` | .01 | .01 | .01 | collection ranges below |
| `TEM.TIME` | .01 | .01 | .01 | PS routine order; MS day anchors; GS day and week representations |
| `C1.VIVRE` | .01 (P) | .01 (P) | .01 (P) | rehearsal with fictional examples, never scored |

Collection ranges for September:

- **PS:** one-to-one correspondence, 1 to 3. Four is a later "when ready" extension and is not planned this month.
- **MS:** compare and rebuild to 4, as the annual plan states for September. The objective's range of six comes later.
- **GS:** up to 10, building from smaller sets. "Beyond where ready" is not planned.

Within the month the order is: first encounter (batches 1 and 2), new depictions and combined cues (batches 3 and 4), then revisit with unseen exemplars (batch 5). No prerequisite edge links two September objectives, because edges require a strictly earlier month.

### Deliberately not assigned

- **Introduced later:** phonology, letters, story comprehension (`LAN.STORY`), ordinal position, shapes (`MAT.SHAPE`), patterns, number problems, measures, space, living things, body, materials, art and EVAR. None of these is an assessed or taught September topic. Colour, size and "round" in `learning_intent` are vocabulary attributes under `LAN.VOC` and give no shape evidence. Sequencing rows are `TEM.TIME`, not story comprehension.
- **Lived evidence only (X):** the third `LAN.VOC` and `LAN.SYN` objective of each grade, `C1.VIVRE.*.02` and all September `PHY.MOVE` objectives. No digital lesson scores them. September therefore has no `PHY` coverage, and this gap should stay visible in reports.

**P objectives** (`LAN.SYN.*.02` and `C1.VIVRE.*.01`) are practice only. Their rows record no competence result.

## Enrichment exposure

The owner asked for shapes, colours, logical sequences, illustrated stories and age-appropriate phonological activities alongside the September progression. They are added as **enrichment exposure**. It is not evidence, not an objective and not early delivery of later-month instruction. Educator review of these contexts is pending.

| `enrichment_family` | PS | MS | GS | What September offers | Formal objective, first introduced (annual plan) |
| --- | --- | --- | --- | --- | --- |
| `shapes` | 2 | 2 | 2 | motif and shape names heard as vocabulary | `MAT.SHAPE`: October (PS, MS), January (GS) |
| `colours` | 2 | 1 | 2 | colour names and free colour choice, beside the `LAN.VOC` colour words | `ART.VIS` marks and colour: December (PS) |
| `logical_sequence` | 2 | 2 | 2 | familiar routines and picture recipes under the `TEM.TIME` theme | `MAT.PAT` repeating units are separate: November (PS), December (MS, GS). No pattern task is added |
| `illustrated_story` | 2 | 2 | 2 | short pictured stories to enjoy, with familiar vocabulary | `LAN.STORY`: November |
| `sound_awareness` | 2 | 2 | 2 | listening to everyday and animal sounds | `LAN.PHON`: October. `ART.SND`: November |

That is 29 rows: 10 PS, 9 MS and 10 GS. The other 37 rows, including the three pilots, are `none`.

For September, the phonological request is met only by environmental sound listening, as preparation for attending to sounds. There is no syllable counting, rhyme task, sound segmentation or phoneme work. Educator review should confirm whether this is enough.

Rules for every enrichment context:

- It comes after the row's task or practice, so it cannot cue a response.
- `optional` can be skipped. `guided` is led by an adult, with no digital response. Neither blocks completion.
- Nothing is scored or recorded, and it has no correct or incorrect feedback, comprehension question or progress claim.
- It does not change `objective_ids`, `learning_intent` or `mechanic`, and must not appear in coverage counts or competence reports.
- Any picture or audio it needs is **in addition to** `proposed_media`, which still covers only the row's task.

## Mechanics

| Label in the matrix | Meaning | Rows |
| --- | --- | --- |
| `current:listen_and_choose` | playable pilot kind | 27 |
| `current:sort_by_group` | playable pilot kind | 9 |
| `current:compare_quantities` | playable pilot kind | 5 |
| `registry-only:guided_practice@1` | template exists in `teka-v2-templates/1`; the pilot player has no renderer | 11 |
| `proposed:place_one_each` | new: one-to-one placement | 3 |
| `proposed:build_collection` | new: make a requested quantity | 3 |
| `proposed:match_equal_sets` | new: match equal quantities across layouts | 3 |
| `proposed:order_sequence` | new: put pictured moments in order | 5 |

41 rows fit the current player. The other 25 depend on a renderer or a new contract, so decide this before producing batch 1, which already contains such rows. The `proposed:` names are not contract identifiers.

If an extension is not built, do not silently convert its rows. `compare_quantities` requires distinct quantities, so it cannot express equal-set matching. A choice among pictured orders would be weaker evidence than ordering and needs educator agreement.

## Rules for production

- **Contract limits:** 2 to 4 choices; 2 or 3 groups; 2 to 8 sort items; compare quantities are distinct and at most 10. There is no score, timer or attempt limit.
- **P objectives:** guided practice only, with no correct or incorrect result recorded as competence.
- **Independent practice:** practice exemplars must differ from the demonstration. Vary position and surface cues.
- **Language:** French audio and text for intro, prompt, help, positive and retry feedback. Syntax items must not be solvable from the pictures alone.
- **Context:** use everyday settings and objects that can be familiar to children in the DRC (home, market, courtyard, water, way to school, local fruit and animals), alongside the Oka world. Local vocabulary and depictions need owner review. Avoid claims about weather or seasons that do not hold across the country; a rain scene is only an example situation.
- **Respect and safety:** never rate emotions, behaviour or social competence. Avoid depicting unsafe child tasks, including in the water-fetching sequence, which should show a safe, accompanied activity.

## Status and open decisions

- `planned`: 63 rows. No lesson text or media has been produced.
- `technically_validated`: the three 3 September pilots, as stated in the Phase 04 brief. Their checks were not rerun for this document. This is not educational or media approval.

Open before release:

1. Preschool educator review of objective splits, ranges, progression, titles and mechanic suitability.
2. Media release decisions for pictures and French audio, including the pilots' media.
3. Build or defer the guided-practice renderer and the four proposed mechanics.
4. Owner review of local vocabulary and cultural depictions.
5. Educator review of the enrichment contexts, and a decision on how to deliver them. No player or contract support for a separate unscored moment has been verified.
6. Media briefs and release decisions for the extra enrichment pictures and audio.

`proposed_media` is a short brief. It assigns no media ID, version or digest.
