# TEKA V2 Phase 03: pilot lesson content (PROVISIONAL)

> **Status: provisional. Nothing here is approved.** These are three local fixture descriptors and a
> media request list. No preschool educator has reviewed them, no media exist, and no approval or
> review status is recorded anywhere in the content. Acceptance is only what is described in
> "Monthly acceptance guide" below, and is still to be done.

## 1. Files

| File | What it is |
| --- | --- |
| `content/v2/pilot/ps-les-mots-du-jardin.json` | PS, `LAN.VOC.PS.01`, 3 × `listen_and_choose` |
| `content/v2/pilot/ms-le-panier-d-oka.json` | MS, `LAN.VOC.MS.02`, 3 × `sort_by_group` |
| `content/v2/pilot/gs-les-coquillages-d-oka.json` | GS, `MAT.CARD.GS.01`, 3 × `compare_quantities` |
| `content/v2/pilot/media-requests.json` | 24 illustration and 45 audio requests (ids, alt text, transcripts, rendered group cells) |
| `tests/unit/v2-pilot-content.test.ts` | Structural and authoring-rule checks against the real contract |

Each lesson file is a small envelope around one `teka-v2-pilot/1` descriptor
(`src/shared/contracts/v2/pilot.ts`):

```json
{ "fixture": "teka-v2-pilot-fixture/1", "provisional": true, "grade": "PS",
  "plannedDate": "2026-09-03", "mediaPinning": "unpinned", "lesson": { "schema": "teka-v2-pilot/1", ... } }
```

The envelope is not part of the contract. `lesson` is the descriptor. As the contract requires, it
carries no lesson id or version; the record that stores it pins those.

### Media refs are unpinned (on purpose)

The contract's `mediaRef` is `{ mediaId, version, sha256 }`. No media bytes exist yet, so any digest
would be made up. The authored refs are therefore exactly `{ mediaId, version }` (`mediaPinning:
"unpinned"`), and the test refuses any other ref shape. To apply the real `pilotLesson` schema, the
test adds a **validation-only** digest derived from the text `validation-only:<mediaId>@<version>`.
That digest is never written to content and does not describe any file.

Once the media are produced (content-addressed, in a separate isolated directory), each ref gets
the real `sha256` of its bytes. The descriptor that results is the one that can be stored.

## 2. Lessons

All 9 activities follow the general renderer. Each has an intro / demonstration, a prompt, help,
positive feedback and retry feedback, and each of those is French text with its own French audio.
Each intro picture shows that intro's own worked example. Only the very first activity (PS
`ecoute-pomme`, the welcome) uses the garden hero `MED2-PILOT-GARDEN`:

| Activity | Intro picture | Why |
| --- | --- | --- |
| PS `ecoute-pomme` | `MED2-PILOT-GARDEN` | welcome hero, shows none of the answer objects |
| PS `ecoute-fleur` | `MED2-PILOT-ART-LEAF` | the example word « la feuille » (not a choice in that round) |
| PS `ecoute-mangue` | `MED2-PILOT-ART-BASKET` | the example word « le panier » (not a choice in that round) |
| MS `tri-1` | `MED2-PILOT-ART-DEMO-MS-GROUPING` | grouping board: apple with the basket, cat with the turtle |
| MS `tri-2` | `MED2-PILOT-ART-BANANA` | the example « la banane est un fruit » (no banana in that round) |
| MS `tri-3` | `MED2-PILOT-ART-CAT` | the example « le chat est un animal » (no cat in that round) |
| GS `compare-1` | `MED2-PILOT-ART-DEMO-GS-2-4` | 2 shells spread beside 4 shells compact |
| GS `compare-2` | `MED2-PILOT-ART-DEMO-GS-3-7` | 3 shells spread beside 7 shells compact |
| GS `compare-3` | `MED2-PILOT-ART-DEMO-GS-5-3` | 5 shells compact beside 3 shells spread |

No intro picture is an answer option of its own round. The test checks this. There is no score,
timer or attempt limit.

**Guided first, then independent.** In each lesson, activity 1 is the guided interaction: its intro
models the task on the round itself. Activities 2 and 3 are independent: their intro shows a worked
example using a word, item or quantity that is **not** on screen in that round, so the intro never
gives away the answer. The test enforces this.

### PS: Les mots du jardin (`LAN.VOC.PS.01`, identify familiar object words)

| # | key | prompt | choices (order on screen) | answer position |
| --- | --- | --- | --- | --- |
| 1 (guided) | `ecoute-pomme` | Touche la pomme. | pomme, feuille, panier | 1 |
| 2 | `ecoute-fleur` | Touche la fleur. | mangue, fleur, panier | 2 |
| 3 | `ecoute-mangue` | Touche la mangue. | feuille, pomme, mangue | 3 |

- All five words are used: pomme, mangue, feuille, fleur, panier. Each is tied to a single picture
  (APPLE, MANGO, LEAF, FLOWER, BASKET).
- **Unambiguous:** the prompt names only the target. *Fleur* and *feuille* sound alike and never
  share a screen. The apple and mango are drawn with no leaf, the flower stem has no leaves, and the
  basket is empty.
- Intro examples: activity 2 models with « la feuille » (not a choice there), activity 3 with
  « le panier » (not a choice there).

### MS: Le panier d’Oka (`LAN.VOC.MS.02`, distinguish categories)

The category markers are the same in every round and are never items: **fruits = empty basket**
(`ART-BASKET`) and **animals = turtle** (`ART-TURTLE`).

| # | key | items (order on screen) |
| --- | --- | --- |
| 1 (guided) | `tri-1` | pomme (fruit), chat (animal), banane (fruit), oiseau (animal) |
| 2 | `tri-2` | poule (animal), mangue (fruit), chat (animal) |
| 3 | `tri-3` | oiseau (animal), mangue (fruit), poule (animal), banane (fruit) |

- Every round has both categories. The rounds use different sets, and the three of them cover all
  six pictures.
- Intro examples: round 2 models with « la banane » and round 3 with « le chat », neither of which is
  on screen in that round. The guided round 1 shows a grouping board with only the two pairs its
  intro sorts (apple with the basket, cat with the turtle). It never shows the banana or the bird,
  which the child sorts alone.
- **Academic limit, for adults:** this evidence is reception and classification only (choosing
  where a picture goes). It does not show that the child can name the category out loud; that is
  `X` evidence, observed by an adult off screen. The parent summary says so. No reading is needed:
  every instruction is spoken, and the group labels are just text alternatives.

### GS: Les coquillages d’Oka (`MAT.CARD.GS.01`, compare collections)

| # | key | target | groups (order: quantity / distribution) | answer position |
| --- | --- | --- | --- | --- |
| 1 (guided) | `compare-1` | most | 3 spread, **6 compact** | 2 |
| 2 | `compare-2` | fewest | **2 spread**, 5 compact, 8 spread | 1 |
| 3 | `compare-3` | most | 4 spread, 6 spread, **8 compact** | 3 |

- Quantities run from 2 to 8, both *most* and *fewest* are asked, and the answer is in a different
  position each time.
- **The distribution is configuration, not artwork.** Each group sets `distribution: "compact" |
  "spread"` (optional field of the `teka-v2-pilot/1` compare group), equal to the suffix of its
  group id. The player draws the group from `quantity` and `distribution` with its fixed layout
  (`distributionLayout` in `src/components/v2/pilot/layout.ts`). Every group uses the same shell at
  the same size in the same canvas, with nothing tied to the target.
- **Screen readers:** the prompt names the target (« le plus » / « le moins »), and each group
  button is described as « *n* fois la même image : Un coquillage. ». The count is different for
  every group, so the comparison works without the picture.
- **Space never gives the answer away.** Every round sets the layout against the count. When the
  target is *most*, the winner is COMPACT and at least one loser is SPREAD and covers more space.
  When the target is *fewest*, the winner is SPREAD and at least one loser is COMPACT. A child who
  picks "the biggest-looking group" gets it wrong. Help and retry feedback tell the child to count,
  not to look at the space.
- **Worked examples:** each intro is spoken and also makes sense without the screen ("Regarde deux
  coquillages bien écartés et quatre coquillages tout serrés…"). Its picture
  (`MED2-PILOT-ART-DEMO-GS-<a>-<b>`) shows exactly the spoken counts and spacing, in the spoken
  order. It uses quantities other than the round's own (2 vs 4, 3 vs 7, 5 vs 3), so no shown
  collection matches a group of the round. The winning count is never said before the answer. The
  positive feedback then explains it ("huit, c’est plus que six et plus que quatre").
- Group labels are neutral and ordinal (« le premier groupe »…). No picture marks the answer.

## 3. Feedback and models

All feedback is specific to its activity. The two optional shared generic clips were not used,
because tying the feedback to the item ("La mangue est un fruit ; la poule et le chat sont des
animaux.") explains more than a generic "Bravo". No two activities share positive or retry text, and
no audio clip is reused. Positive feedback names *why* the answer is right. Retry feedback restates
the rule (listen again / fruit or animal / count, don't judge by space) without naming the answer or
pointing at a position.

## 4. Media requests

`media-requests.json` lists every media item a descriptor uses, plus the shell style master. For
each one it records the id, `version: 1`, the kind, the grade scope and the exact uses
(`grade:activity:role`). The test derives each of these from the descriptors and requires an exact
match.

- **Illustrations:** French `altFr` (valid for the Phase 02 media contract) and a `contentDetail`
  brief. Ids: `MED2-PILOT-GARDEN`, `MED2-PILOT-ART-{APPLE, MANGO, BANANA, LEAF, FLOWER, BASKET,
  CAT, BIRD, HEN, TURTLE, SHELL}` and the four worked-example pictures
  `MED2-PILOT-ART-DEMO-{MS-GROUPING, GS-2-4, GS-3-7, GS-5-3}`. Codex composites the demos from the
  existing pictures. The GS demos use the shell sprite and the player's fixed cells.
- **Group ids** `MED2-PILOT-ART-GROUP-<Q>-<COMPACT|SPREAD>` are **aliases of the single shell
  sprite** `MED2-PILOT-ART-SHELL`. Each delivers the identical single-shell file (same bytes, same
  digest), never a picture of a collection, so the shell is identical in every group. The player
  builds the collection from the lesson configuration. Each request keeps
  `group: { quantity, layout, shellStyle: "MED2-PILOT-ART-SHELL", cells }`, where `cells` are
  exactly the rendered shell centres as cells of the 40 × 40 grid of the 100-unit canvas
  (centre = 2.5 × cell; `distributionCells`). The test requires an exact match with the player's
  layout. All group ids share the shell's own alt text, « Un coquillage. ». The count reaches
  assistive technology through the player's description (« *n* fois la même image : … »), worded
  the same way for every group, so no group is singled out.
- **Audio** `MED2-PILOT-VOICE-<GRADE>-<ACTIVITYKEY>-<INTRO|PROMPT|HELP|POS|RETRY>`, at most 48
  characters. `transcriptFr` is exactly the descriptor text it voices.
- The file has no bytes, digests, paths, URLs or review status.

## 5. Educator / source crosswalk (provisional)

Source: `C1`, the consolidated cycle 1 programme cited in `content/v2/foundations/curriculum-release.json`
(release `fr-cycle1-2026-2027`, `v0.2-objectives-draft.1`, status `provisional`). Every objective
row is still marked "provisional; preschool educator review pending".

| Lesson | Objective | C1 anchor | Objective statement (source row) | Evidence | What the pilot shows | What it does not show | Educator questions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PS Les mots du jardin | `LAN.VOC.PS.01` | pp. 7–8 · vocabulary | identify familiar object and action words | O (receptive matching) | Hears an object word and picks its picture from 3 | Action words, active naming (X) | Are these 5 words familiar to PS children in DRC homes? Are 3 choices right for PS? |
| MS Le panier d’Oka | `LAN.VOC.MS.02` | pp. 7–8 · vocabulary | distinguish familiar attributes, categories and related words | O (receptive) | Sorts pictures into fruit / animal | Naming or explaining the category (X); attributes | Is a turtle a clear "animals" marker? Is the hen seen as an animal rather than food? |
| GS Les coquillages d’Oka | `MAT.CARD.GS.01` | pp. 36–42 · cardinal use | enumerate, make and compare collections to ten or beyond where ready | O (select / compare quantities) | Compares 2–3 collections (2–8) when the layout conflicts with the count | Building collections, verbal counting (X), numerals | Is 6 vs 8 too close for September GS? Should rounds stay at 2 groups? |

Placement: all three objectives have `introduce = 2026-09` in `cycle1-objectives.json`, and the
pilot uses them at the *introduce* stage.

## 6. Monthly acceptance guide (provisional)

Use this checklist for each month's pilot content, starting with September 2026. A lesson is
accepted only when every line is ticked **and** the named person records the decision outside these
files (the content never states its own approval).

### 6.1 Calendar (exact)

- [ ] `plannedDate` is `2026-09-03` for each of PS, MS and GS, one lesson per active grade (the
      planned capacity is one pilot lesson per grade on that day).
- [ ] The date falls within `drc-preschool-2026-2027` (2026-09-01 … 2027-07-02), on an eligible
      weekday (Thursday, ISO 4), not a holiday, and outside every vacation (the first is
      `detente-t1`, 2026-11-05 … 07).
- [ ] The planned month equals the objective's `introduce` month (2026-09).
- [ ] For later months, the plan moves to that month's dates and stage (`practice` 2026-10,
      `consolidate` 2026-11, `revise` 2026-12) and these checks are run again.

### 6.2 Integrity

- [ ] `npx vitest run tests/unit/v2-pilot-content.test.ts` passes (not yet run).
- [ ] The descriptors pass the real `pilotLesson` schema. Each designed answer returns `correct` and
      every other option returns `retry` through `checkPilotAnswer`.
- [ ] Once the media exist, every ref is pinned to its real `sha256`. Every media record is in scope
      for its grade, French alt / transcript, and checked for rights. Transcripts equal the
      descriptor text. Every group id resolves to the same digest as the shell sprite. Each GS demo
      shows exactly its spoken counts and spacing.
- [ ] Nothing in the content embeds bytes, URLs, paths, digests invented before the bytes exist, or
      a self-declared review / approval status.

### 6.3 Diversity and accessibility

- [ ] Pictures and the garden hero reflect a Central African setting. Any child shown looks Central
      African and is gender-neutral. Oka is referred to without gendered pronouns.
- [ ] Each picture has one subject on a plain background, with no text, numerals, ticks or
      highlights. The objects within one activity have similar visual weight.
- [ ] Every instruction can be heard (no reading needed). Every picture has French alt text. The
      group description gives the count in the same way for every group.
- [ ] Selection is by tap or click only. Nothing relies on colour alone, and nothing depends on
      position words.
- [ ] Every voice clip is natural French at a calm pace for a young child, with the same voice
      across a lesson.

### 6.4 Approval (outside the content)

- [ ] A preschool educator reviews the pedagogy (crosswalk questions in section 5) and the French.
- [ ] The owner accepts the lessons for the pilot.
- [ ] Each media version gets its review lineage in its own media record (Phase 02 contract). Only
      then can a stored lesson version reference it.

Until all of the above is recorded, these files stay provisional local fixtures.
