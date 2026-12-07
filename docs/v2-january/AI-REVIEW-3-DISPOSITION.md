# January 2027: disposition of AI review 3 (verification pass, phase D)

Source: `AI-REVIEW-3-VERIFY.md` (commit c0776e2): 0 BLOCKER, 0 MAJOR, 12 MINOR (J3-1 … J3-12).

The author applied these corrections (Claude Code, phase D, 2026-12-07). This is **not** an independent review.
« Fixed » means the cited defect is no longer present in the cited items; whether the change is pedagogically adequate
is for the next reviewers. French wording changes still need the French-listening gate.

Totals: **fixed 11 (J3-1 … J3-11), partly 1 (J3-12, also recorded for the educator).**

## Validator (J3-10; `scripts/v2/month.ts`, January only through `nearDuplicates` / `structuralCues`)

Each loophole the reviewer listed, and what now closes it (unit tests in `tests/unit/v2-january.test.ts`, « closes the
round-3 gaps … »):

| # | Loophole | Change |
| --- | --- | --- |
| 1 | descriptive rank labels skipped | `labelRank` reads ordinal words (premier … dixième), size scales (court/moyen/long, petit/moyen/grand, léger/moyen/lourd, mince/moyen/gros) and a final letter or number; name labels (« l’œuf ») give no rank and are skipped |
| 2 | near order (one swap) | with 4 items or more, labels within one swap (one inversion) of the answer order or its reverse are flagged; with 3 items only the exact order or reverse (every 3-permutation is within one swap of one of them) |
| 3 | « carte 10 » before « carte 9 »; mixed prefixes | the final token is compared alone, numbers as numbers |
| 4 | listen_and_choose only | `answerPosition` also reads compare_quantities (the unique most / fewest group) and match_equal_sets (the unique group equal to the model) |
| 5 | sizes under 6 items skipped | with 2–5 items of a size, no position may hold more than ceil(count/n)+1 answers |
| 6 | no in-lesson run check | `positionRunIssues`: two choosing items in a row in one lesson with the answer at the same position is an issue |
| 7 | 2-choice band loose (25–80 %) | 2-option band is now 35–65 % |
| 8 | no comparison inside the month | the one-choice and sort-repeat rules also compare each item with the same grade's earlier January dates (`…_repeated_in_month`) |
| 9 | 2-choice items skipped; `-ITEM` variants | two-option items are compared as « the same two pictures, whichever is the answer »; `ITEM` is dropped when loosening ids (`FISH-ITEM` = `FISH`) |

The cross-grade sort hit through generic group keys (B2 note on `ms0129-2` vs September GS) is left as is: it reported a
real same-mechanic repeat; no false positive was seen on the current content.

Run of these rules on the round-3 content (HEAD c0776e2, content stashed): they report J3-1 (`ms0128-2` vs `ms0107-1`,
in month), J3-9 (`ps0115-1` vs Nov `ps1110-2`; `ms0107-2` vs Dec `ms1203-1`), an in-month repeat of `ms0119-2` vs
`ms0108-1` (same answer, two pictures shared, same objective), and three in-lesson runs (`ps0119-1/2/3`,
`ms0125-1/2`). After phase D: `january full: OK`; October, November and December full OK unchanged.

## Rows

| ID | Sev. | Disposition | What changed / why |
| --- | --- | --- | --- |
| J3-1 | MINOR | fixed | The vacation sort `ms0107-1` now uses objects: pain, seau (one clap) / citron, poupée (two claps); prompt, retry, positive, parent summary and COVERAGE (« object and animal words ») updated. `ms0128-2` keeps œuf, chat / oiseau, tortue. The new in-month sort rule reports the old pair. |
| J3-2 | MINOR | fixed | `gs0112-2` distractor a is now `RIBBONS-YELLOW4S1-ORANGE5S4` (both ribbons off the line, yellow shorter); b keeps yellow on the line; the answer has both off the line. Two of three cards now have no ribbon on the line, so the answer is not the odd layout. Rendered and looked at (`local-art-v6`). |
| J3-3 | MINOR | fixed | `ms0120-3` intro: « … Oka avance ou recule case par case. Regarde : il est sur la case trois. S’il recule d’une case, il arrive sur la case deux. »; intro picture Oka waving (no longer a distractor card); summary « avancer ou reculer ». |
| J3-4 | MINOR | fixed | `ms0126-1`: « Les yeux fermés, tu goûtes une petite cuillerée de quelque chose. » French listener to confirm. |
| J3-5 | MINOR | fixed | `ms0105-2` is now « Une seule forme est plate. Touche-la. » (cone / cube / flat triangle; answer the triangle), so it no longer repeats October's « Touche le cône. »; intro no longer shows a triangle (Oka waving) and models flat vs volume with other objects; help asks which shape could be taken in the hand and turned. |
| J3-6 | MINOR | fixed | `gs0126-1`: « les sandales » replaced by « le sifflet » (`DEC-ART-WHISTLE`, one obvious name, starts with S). The stale « sac » in the human-recording spec (`needs-sound-asset.tsv`, `sound-needs-GS.tsv`) now reads « sifflet ». |
| J3-7 | MINOR | fixed | Positional labels (« première carte » …, « première image » …) in `gs0126-1`, `gs0126-2`, `gs0108-1`, `gs0108-2`, `gs0108-3`. The spoken prompts and positives still name the words (that is the task). |
| J3-8 | MINOR | fixed | `ps0127-1` help: « Regarde chaque animal. Lequel ressemble le plus au poussin ? »; the beak and feathers stay in the retry only. |
| J3-9 | MINOR | fixed | (a) `ps0115-1`: « pain » / « main » (`P05B-ART-GS-BREAD`, `OCT-ART-PS-BODY-HANDS`); texts, summary and the human-recording spec updated. (b) `ms0107-2`: « Touche l’image dont le nom fait deux claps. » on pain / chat / oiseau (answer oiseau); a chat / chien / oiseau set was an exact November PS set, so the bread card replaces the dog. |
| J3-10 | MINOR | fixed | See the validator table above. Content found by the new rules was changed: `ms0119-2` (now bell « ding » and maracas « tchic », two choices, answer the maracas; every three- and four-instrument set with one answer was already used by an earlier month, so the item is a two-choice between the two instruments of the pattern; real-sound spec updated), `ps0119-2` groups swapped, `ms0125-2` choices reordered. |
| J3-11 | MINOR | fixed | `gs0120-1` label « les œufs » → « l’éclosion » on HEN-HATCH. |
| J3-12 | MINOR | partly | `ms0129-2`: the bead (drawn as large as the table) is replaced by a wool pompom (`P04-ART-B5-MS-POMPON`). The chair stays: no library card shows an object whose weight is clear from the picture (big stone, sack of rice). **For the educator:** whether this world-knowledge sort counts as O evidence for VIV.MAT.MS.01, and whether a child-size chair reads as « lourd ». |

## Leftovers named by the coordinator

| Item | Disposition | What changed |
| --- | --- | --- |
| `gs0107-1/2/3` (J2-7) | fixed | `gs0107-1` portail → potager (distractors portail → maison, robinet → potager); `gs0107-2` poulailler → maison (distractors poulailler → robinet, manguier → maison); `gs0107-3` promenade portail → manguier → potager. Six new January route overlays whose routes (as drawn, undirected) no earlier month showed, and the new `MAP-MARK-TREE`; `MAP-MARK-GATE` and `-GARDEN` reused from October. Rendered with the October plan and looked at. |
| `gs0128-1` (J2-8, J1-10) | fixed | manguier → portail on `MAP-ROUTE-TREE-HOUSE`, `-TREE-GATE`, `-GATE-HOUSE` (no October route; two cards are also distractors in the vacation lesson 01-07). A first draft used `TREE-TAP` and `HENHOUSE-GATE`, which draw the same lines as October's `TAP-TREE` and `GATE-HENHOUSE`; they were replaced. |
| `gs0128-3` (J2-8) | fixed | « Touche la file où le chat est juste avant la poule. » on three new rows (tortue, chien, chat, poule, poisson; and two reorders), not November's three rows. Help, retry, positive updated. |
| `ms0118-1` (J1-40) | fixed | Intro: « Regarde : voici trois mangues. Maman va en mettre encore deux avec elles. » (no basket that the picture does not show). `ms0125-3` unchanged (spoken problem; educator decision as before). |
| Round-1 row J1-10 | amended | `AI-REVIEW-1-DISPOSITION.md` J1-10 now reads « partly (amended in phase D) » with the history and the phase-D change. |
| J1-7, J1-22, J1-23, J1-39 / J2-10 | not changed | Educator or owner decisions, or new questions with new pictures (unchanged from B2). |
