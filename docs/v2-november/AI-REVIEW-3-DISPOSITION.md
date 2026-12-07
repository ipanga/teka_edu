# November 2026: AI verification round 3, disposition (2026-12-07)

This register answers `AI-REVIEW-3-VERIFY.md` (09a3b8b), a fresh-context AI verification of the round-2 fixes and
the 15 AI pictures. It found 0 blockers, 1 major and 7 minors, and judged all 15 pictures acceptable as candidates.

The fixes below were applied by the author session (Claude). That is self-review, not an independent check. No
human reviewed anything, and every human gate stays open: educator, French listening, illustration and rights
review, supervised child and device tests, and owner acceptance.

| ID | Item | Disposition |
|---|---|---|
| R3-1 (MAJOR) | ps1126-2 help | **Fixed.** The help is now « Ferme les yeux et redis l’histoire du matin dans la cour. Qui avait soif ? » and names no animal. The retry already named none. |
| R3-2 | ms1105-2 and ms1127-2 intros | **Fixed.** The intros no longer describe the structure of the unit. They now say « …Écoute bien tout le motif, et trouve le morceau qui revient. » |
| R3-3 | gs1113-1 | **Fixed.**<br>- The « porter » card (P04-CARRY, a boy with a box) is replaced by an existing laundry scene, WASH-RUN (« décrocher »). All three cards now show Sara and her grandmother with the laundry: étendre / décrocher / plier, and the answer is plier.<br>- The intro verbs now match the cards.<br>- The help is no longer circular: « Plier, c’est rabattre le linge sec en petits carrés, pour le ranger. »<br>- The retry now holds for every wrong card.<br>- The summary and the COVERAGE intent were updated.<br>The validator accepts this card set. gs1126-1 uses the same three pictures, but its answer is décrocher. |
| R3-4 | gs1111-3 | **Text fixed, picture point recorded.** The narrator is now « une petite fille » instead of « Sara », because the MS-TREE cards do not show the series Sara. No art was regenerated. Drawing Sara versions of these four scenes stays an option for the human illustration review. |
| R3-5 | ms1119-1 | **Fixed.** There is a new local card, `MED2-NOV-ART-NUMSTRIP6-GAP-6`. The choices are now GAP-6 / GAP-2 / GAP-5 (answer 5), so the card set is no longer the one used in October ms1026-1. The validator accepts it. |
| R3-6 | ms1106-1/2 | **Partly fixed.** ms1106-2 now asks for « le dernier » in a six-animal row (answer: the bird in 6th place; distractors 5th and 4th). That is a new demand after October. Title, summary and COVERAGE were updated. ms1106-1 (2nd in 5 animals) stays as consolidation; the educator decides. |
| R3-7 | gs1130-3, GRANDMA portrait salience | **Recorded for the human illustration review.** No regeneration. Possible remedy: give MAMA a patterned pagne in other colours. |
| R3-8 | WASH-HANG against WASH-RUN | **Recorded for the human check at phone size (about 150 px).** No regeneration. The rain drops in RUN are faint. The sky (sun against grey) and the container (basin against basket) are the visible differences. |

## Media after the fixes
- **Audio:** only the changed clips were re-synthesized, with the same pinned Piper setup in the offline container. The receipt is `audio-ws/receipt.txt` (synth-2). The phase C records are kept as `audio-ws/november-audio-phaseC.json`.
- **Local art:** re-rendered to `local-art-v6`. It adds NUMSTRIP6-GAP-6.
- **Media root:** the new root is `media-root-v2`. `media-root-v1` is kept unchanged.

## Counts
- **Major:** 1 of 1 fixed.
- **Minor:** 7 in total.
  - 4 are fixed: R3-2, R3-3, R3-4 (text) and R3-5.
  - 1 is partly fixed: R3-6.
  - 2 are recorded for human review: R3-7 and R3-8.
- **Pictures:** none regenerated.

## Phase E (2026-12-07): clip duration fix after the final regression
- **Problem:** `MED2-NOV-V-GS-1125-1-INTRO` lasted 17.49 s, which is over the player probe's 17 s ceiling.
- **Fix:** the gs1125-1 intro is shortened. It keeps the four story steps in order (sun and hanging out the laundry, clouds, drops and taking it down, folding inside while it rains). It drops only the framing sentence « Écoute toute l’histoire du linge » and « gros », « premières » and « sur la corde ». The prompt still asks the child to order the story.
- **Re-synthesis:** the clip was re-synthesized with the same pinned Piper setup in the offline container. The new clip lasts **12.71 s**; the digest pinned by `media-root-v3` and the published editions is `395a4708715d…` (560388 bytes). *(Corrected in phase F, review 06-C N-12: this line first gave `02d93e29…`, which is the raw WAV of the intermediate 14.8 s attempt in `audio-ws/out`, not the clip in any root. Phase F re-synthesized this intro again, as `@2`; see `STATUS.md` phase F.)* The receipts are synth-3 and synth-4, both exit=0. A first, intermediate shortening gave 14.8 s; its WAV stays in `audio-ws/out` but is not in any media root. The phase D records are kept as `audio-ws/november-audio-phaseD.json`.
- **Clips over 15 s:** a scan of all 940 November clips found two, both under the ceiling and so left unchanged:
  - `MED2-NOV-V-GS-1102-1-INTRO`: 16.56 s;
  - `MED2-NOV-V-MS-1116-1-INTRO`: 15.36 s.
  No clip is over 17 s.
- **Media root:** the new root is `media-root-v3`, with 1323 assets (383 illustrations, 940 audio) and missing 0. `media-root-v2` is kept.
