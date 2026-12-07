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
