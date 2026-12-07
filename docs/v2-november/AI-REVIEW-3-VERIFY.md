# November 2026 V2 lessons: AI verification of round-2 fixes and new pictures (2026-12-07)

**This is an AI review by a fresh-context Claude session, not a human review.** It closes no educator, French
listening, illustration, rights, safeguarding, child/device or owner gate. Only this file was written. Nothing was
committed or run (no servers, no databases).

**Scope.** Worktree `teka-v2-november`, branch `claude/v2-november-2026`, HEAD `62aeb72`. I did not read
`AI-REVIEW-2-DISPOSITION.md`.
- **Text:** every November activity dumped to text, and a per-activity diff of `b890615..62aeb72` (37 activities and
  6 headers changed). I compared the changed items with the October and December content, and with September and
  phase05b where pictures are shared, by picture use and prompt.
- **Pictures seen:** the 15 AI pictures, as media-root renditions (768×512 or 512×512) checked against the
  `generated-art-v1` hashes, with the October/P04 references beside them. Also 24 local cards used as choices.
- **Media:** all 383 November art ids and 941 other ids resolve in `media-root-v1/manifest.json`.

## A. Round-2 BLOCKER/MAJOR and round-1 partials

| ID | Item | Status | Evidence (current content) |
|---|---|---|---|
| R2-B1 | gs1109-3 | **Resolved** | « six et encore une, cela fait sept », and count is 7. |
| R2-M1 | ms1105-2, ms1118-3, ms1127-2, gs1106-2 | **Resolved, minor remainder** | Help: « Redis tout le motif… Quel morceau revient ? ». Retry: « Écoute encore le motif jusqu’au bout… ». ms1105-1, gs1106-1, ms1118-2 and ms1127-3 were made the same way. The intros still describe the unit (R3-2). |
| R2-M2 | gs1102-3, ms1104-2 | **Resolved** | Help and retry ask about Sara’s role and where the goat goes. They no longer name the picture feature. |
| R2-M3 | gs1116-2 vs ms1104-3 | **Resolved** | GS now asks « juste avant la fin » among the 4 scenes (answer CHASE). MS keeps « la fin ». |
| R2-M4 | gs1113-1 (ps1118-1) | **Resolved** | GS now uses « plier » (WASH-FOLD), which is not used in October or December. ps1118-1 stays a PS item, as advised. A new weak distractor is in R3-3. |
| R2-M5 | gs1111-3 | **Resolved, minor remainder** | New afternoon récit (run → book → eat → sleep). The order is not a routine, and these 4 cards were never ordered before. The named « Sara » does not look like the series Sara (R3-4). |
| R2-M6 | ms1119-1/2/3 | **Resolved, minor remainder** | 1119-2 moves backwards (6 −2 → 4), which is new. 1119-3 does 4+2 = 6 on new art. 1119-1 asks for gap 5, but uses the same 3 cards as Oct ms1026-1 (R3-5). |
| R2-M7 | gs1126-2 | **Resolved [seen]** | New BUCKET-HEAVY and BUCKET-LIGHT. One card shows a full bucket carried with two hands and a strained, leaning girl. The other shows an empty bucket swung in one hand. Both read clearly at card size. |
| R1-M12 | ms1106 | **Partly (no real progression)** | Ranks are now 2nd (5 animals), 5th (6) and 4th (6). October already asked the 2nd twice and the 5th in 6-animal rows (ms1016-2). Only « 4th in 6 » is new (R3-6). |
| R1-M13 | ms1119-2 | **Resolved** | Backward move, and the answers now differ (4 and 6). |
| R1-M14 | gs1113-1 | **Resolved** | Same as R2-M4. |

**Regressions:** one. A round-2 fix to ps1126-2 introduced a new answer leak (R3-1).

**Diff scan, otherwise clean:**
- **Answer keys:** right and unique for every changed item. This includes gs1117-1 (8 compact > 7 > 6 spread, positive « huit »), ms1106 rows, ms1119 strips and gs1106-2 (ABCC → boum).
- **Round-2 minors fixed in the diff:** m1 (BOY-SCHOOL), m2, m3, m5–m11, m12, m13, m14 and m18 (gs1117-1). For m4, see R3-1.
- **French:** no errors found.

## Findings register

| ID | Sev. | File / activity | Problem | Fix |
|---|---|---|---|---|
| R3-1 | **MAJOR** | 11-26 PS `ps1126-2` H | **New leak by elimination.** The help « la poule se promène, l’oiseau chante. Et qui a soif ? » rules out both distractors (poule, oiseau), so only the chèvre is left. This is the R2-M1 class, introduced by the R2-m4 fix. | « Ferme les yeux et redis l’histoire du matin dans la cour. Qui avait soif ? » Name no animal. |
| R3-2 | MINOR | `ms1105-2` I, `ms1127-2` I | The intros say « un son revient deux fois de suite, puis un autre son arrive » and « commence par un son, puis un autre son revient deux fois ». The prompt stops just where this tells the child that the *other* sound comes next. | « Écoute bien tout le motif, et trouve le morceau qui revient. » |
| R3-3 | MINOR | 11-13 GS `gs1113-1` | The « porter » card, P04-ART-CARRY, shows a boy carrying a box: no linge, no Sara or grand-mère, and a different format. The prompt names Sara and her grand-mother, so the card is ruled out at once and the item is effectively 2 choices. It also contradicts the intro « avec le linge… porter ». The help « Plier, c’est replier… » is circular. | Use WASH-RUN (« décrocher ») or WASH-CLOUDS as the third card, and change the intro verbs to match. Help: « Plier, c’est rabattre le linge sec en petits carrés. » |
| R3-4 | MINOR | 11-11 GS `gs1111-3` | The récit is « Sara », but the cards are the P04 MS girl (teal top, mustard skirt). The series Sara wears a yellow dress, in her portrait and in the goat and laundry scenes. | Use « une petite fille » or another name, or draw Sara versions. |
| R3-5 | MINOR | 11-19 MS `ms1119-1` | Its cards (NUMSTRIP6-GAP-3/4/5) are exactly the cards of Oct `ms1026-1`. Only the target moves from 4 to 5. | Accept as consolidation, or make a new strip (for example GAP-6, or a 1–8 strip). |
| R3-6 | MINOR | 11-06 MS `ms1106-1/2` | Same ranks as October: the 2nd (ms1006-2, ms1030-3) and the 5th in 6-animal rows (ms1016-2). | Give one item a new demand, e.g. « le dernier » in 6 animals, or the 6th. Educator to decide. |
| R3-7 | MINOR | 11-30 GS `gs1130-3` [seen] | The answer portrait GRANDMA has the busiest, most saturated pagne. MAMA is plain green, and Nino is plain too. The pagne is the intended identity cue (it matches WASH), but the answer is also the most eye-catching card. | Human illustration review. You could give MAMA a patterned pagne in other colours. |
| R3-8 | MINOR | WASH-HANG vs WASH-RUN [seen] | The gestures are almost the same (the grand-mère’s hand at the line, Sara at a container). The difference is the sky (sun against grey) and the basin against the basket. The drops are faint at card size. In gs1126-1 the cue is « il pleut », so this works, but check it at 150 px. | Human check at phone size. Make the rain more visible if needed. |

**Counts:** 0 BLOCKER, 1 MAJOR (R3-1), 7 MINOR.

## B. Pictures (AI judgement from viewing; not a human illustration review)

| mediaId | Brief met? | Use (answer = A) | Leak or contradiction? | Series consistency | AI verdict |
|---|---|---|---|---|---|
| GS-GOAT-TIE | Yes. Nino ties the goat at the stake, the garden is far, no Sara. | gs1102-1, ms1104-2/3, gs1116-2, ms1125-2 | None | Same courtyard, blue door, goat | Accept as candidate |
| GS-GOAT-GARDEN | Yes. The goat eats leaves, the rope trails, the stake is empty, no person. | ms1104-2 A | None | Consistent | Accept |
| GS-GOAT-CHASE | Yes. Sara blocks with her arms out, Nino reaches. | gs1102-3 A, gs1116-2 A | None. It is the only running scene, which is expected for recall. | Consistent | Accept |
| GS-GOAT-BACK | Yes. Water bowl, Sara pats the goat. | ms1104-3 A | None | Consistent | Accept |
| GS-WASH-HANG | Yes. Sun, a basin of wet clothes. | gs1113-1, gs1126-1 | None | Same Sara and grand-mère | Accept (R3-8) |
| GS-WASH-CLOUDS | Yes. Grey clouds, Sara points, no rain. | gs1119-2 A | None | Consistent | Accept |
| GS-WASH-RUN | Yes. Drops, unpinning, a basket. | gs1125-3 A, gs1126-1 A | Drops are faint | Consistent | Accept (R3-8) |
| GS-WASH-FOLD | Yes. Indoors, a pile, rain through the door. | gs1113-1 A, ms1130-3 A | None | Consistent | Accept |
| GS-PORTRAIT-SARA / -NINO | Yes. Same clothes as the scenes, no props. | gs1116-1 A / gs1130-2 A | None | Consistent | Accept |
| GS-PORTRAIT-GRANDMA | Yes. The pagne matches WASH. | gs1130-3 A | Salience (R3-7) | Consistent | Accept, flagged for human review |
| GS-PORTRAIT-MAMA | Yes. Clearly younger, a different (green) pagne. | gs1130-3 distractor | None | Not in any story, by design | Accept |
| GS-BUCKET-HEAVY / -LIGHT | Yes. Matched pair, same girl, path and bucket. Only the load and posture differ. | gs1126-2 A / distractor | None. Heavy against light is readable. | Same girl as the Oct bucket set (not Sara; the prompt says « la fille ») | Accept |
| PS-BOY-SCHOOL | Yes. Same boy type, morning sun, satchel, not a girl. | ps1119-1, ms1123-2 (items) | The sun is clearly morning. The cream vignette differs a little from the full-bleed interiors. | Acceptable | Accept |

**Local cards spot-checked (24) [seen]:**
- **Cards:** ROW 6-animal set (4 rows), ROW 5-animal (3), NUMSTRIP6-OKA-4/5/6, STRIP6-OKA-4/5, SHAPE circle/triangle/square, SIL mango/apple, COLL-PEBBLE-7/8/9, COLL-APPLE-4/5/6, SPLIT-BANANA-4-1/3-1/4-2.
- **Result:** size, colour, stroke and spacing are uniform within each choice set. No card stands out except by the tested feature.
- **Pebble layouts:** PEBBLE-9 is laid out as 3×3 and PEBBLE-7/8 as two rows. This is fine, because the child must count.
- **P04 PEBBLE tokens:** they render as single pebbles on transparency, so the player draws the quantity. They were not judged as cards.

Human gates stay open: educator, French listening, illustration and rights, safeguarding, supervised child/device
tests, and owner acceptance.
