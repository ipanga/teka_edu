# January 2027: disposition of AI review 2 (phase B2)

Source: `AI-REVIEW-2.md` (commit 396fb6c), 17 new findings: 0 BLOCKER, 6 MAJOR, 11 MINOR.

The author applied these corrections (Claude Code, phase B2, 2026-12-07). This is **not** an independent review. Each
row says what changed. Whether a change is pedagogically adequate is for the next reviewers to decide. « Fixed » means
the cited defect is no longer present in the cited items. « Partly » and « Not » rows say what remains.

Totals: **fixed 14, partly 2, not 1.**

- MAJOR: 6 fixed.
- MINOR: 8 fixed (J2-9, J2-11 … J2-17), 2 partly (J2-7, J2-8), 1 not (J2-10).

## Validator changes (`scripts/v2/month.ts`, January only through `structuralCues`, plus the widened duplicate rules)

- `answer_position_unbalanced`: per grade and per choice count (2, 3, 4) with at least 6 items, each position must hold
  between 0.5/n and 1.6/n of the answers. Full mode, January only (`structuralCues: true`); earlier months are approved
  and not rechecked by this rule.
- `labels_sort_into_answer_order`: an order_sequence whose labels encode a rank (final single letter or number, or an
  ordinal word) must not sort into the answer order or its reverse. Name labels (« l’œuf », « le poussin ») are not
  ranks and are skipped.
- `scored_item_one_choice_from_other_month` now also hits when the objective and the answer picture are the same as an
  earlier month's item (one choice changed or not), whatever the prompt wording. `LAN.STORY.*` objectives are exempt
  from this objective test, because each month tells another story; the prompt test still applies to them.
- New `scored_sort_two_items_from_other_month`: a scored sort with at least 2 (item, group) pairs in common with an
  earlier month's sort, and at most 2 items changed. Groups are compared by group key and by group picture.
- Unit tests (`tests/unit/v2-january.test.ts`): sort with 2 items changed is caught and with 3 changed is not; same
  objective and answer with a reworded prompt is caught; a story objective is not; the position band (unbalanced set,
  balanced set, too few items); the label rule (A-B-C, C-B-A, scrambled, ordinals, name labels); and the committed
  month has no position or label issue. One B1 test now also changes the objective, because the widened rule correctly
  catches a same-objective rewording.

Pre-fix run of the final rules on the committed B1 content (stash of the content changes, same validator): it reports
the four targeted repeats (`gs0127-1` vs Nov `gs1103-1`; `ms0126-1` vs Nov `ms1102-1`; `ms0126-2` vs Nov `ms1127-1`;
`ms0128-2` vs Oct `ms1020-1`; `ms0129-2` vs Sep `2026-09-18/GS` through the group keys), `ps0106-1` vs Nov `ps1109-1`,
`ps0126-2` vs Oct `ps1005-2`, the four letter-label items and the four position imbalances (GS 3-choice position 1:
6 %; MS 3-choice position 1: 3 %; PS 3-choice position 1: 12 %, position 3: 60 %). After the fixes: `january full: OK`.

Note on `ms0129-2`: the round-2 register names Oct `ms1019-1` / Nov `ms1124-2` as the earlier sorts; the widened rule
reported the September GS sort instead (same group keys). The item was redesigned in any case (J2-6).

## Rows

| ID | Sev. | Disposition | What changed / why |
| --- | --- | --- | --- |
| J2-1 | MAJOR | fixed | No player shuffle (earlier months unchanged). The answer of every January listen_and_choose item was moved to a balanced position, per grade, with no same position twice in a row inside a lesson; positional labels (« première image » …) were re-set to their new places. Distribution now: PS 2-choice 4/4, PS 3-choice 8/8/9, MS 3-choice 11/11/10, GS 3-choice 10/11/10, GS 4-choice 1/0/1/1. Help/retry/positive texts were scanned for position words: none refers to a choice position. New validator check `answer_position_unbalanced` with unit test. |
| J2-2 | MAJOR | fixed | Ribbon letters reassigned out of answer order: `ms0111-3` B/C/A, `gs0112-1` C/A/D/B, `gs0112-3` G/E/H/F, `gs0119-3` K/I/L/J (neither alphabetical order nor its reverse is the answer). New check `labels_sort_into_answer_order` with unit test. |
| J2-3 | MAJOR | fixed | `gs0127-1` now sorts six / huit (`DEC-NUMERAL-6/8`) with dots 8, collection of cups 6, pebbles 8, dots 6; prompt, positive and parent summary updated. The widened sort rule no longer reports it. |
| J2-4 | MAJOR | fixed | `ms0126-1`: tasting with eyes closed, sweet or salty → the mouth (ear / feet / mouth). `ms0126-2`: an object in a bag, soft or prickly → the hands (hands / eyes / feet). New help, retry and positive; neither help names the answer. Parent summary and COVERAGE intent updated. |
| J2-5 | MAJOR | fixed | `ms0128-2` now sorts œuf, chat (one clap) and oiseau, tortue (two claps); the Sara portrait is gone; every picture has one obvious name. Intro, positive, parent summary and COVERAGE intent updated. Shares at most one item with Oct `ms1020-1`. |
| J2-6 | MAJOR | fixed | `ms0129-2` follows the COVERAGE plan: heavy / light (VIV.MAT.MS.01), groups `NOV-ART-GS-BUCKET-HEAVY` / `-LIGHT`, items table, chaise (lourd) and feuille, perle (léger). Intro, prompt, help, retry, positive, title (« Au revoir janvier : long, lourd, léger »), parent summary and COVERAGE row updated. |
| J2-7 | MINOR | partly | Changed: `ms0105-2` asks for the cone among flat triangle / cone / cube; `gs0105-1` asks for lower-case r among n / h / r; `ps0106-1` asks which body part stamps « boum, boum » (eyes / feet / nose) and its intro no longer says « Oka marche avec ses pieds ». Not changed: `gs0107-1/2/3` (routes) and `ps0106-2` (ear): new route cards and a different promenade need new local cards, not done in this pass; these items are in the optional vacation week. |
| J2-8 | MINOR | partly | `ms0120-3` now moves back two from five (answer strip with Oka on 3, distractors 4 and 1), not November's 4/5/6 set. `gs0128-1` and `gs0128-3` unchanged: a two-step route or new ROW cards need new local art. |
| J2-9 | MINOR | fixed | `gs0114-1` choices: chien / poule / chèvre / chat (four choices; the hen is in the story). With three choices chien / poule / chat the set equalled Dec `ps1211-1`, so the goat stays as a fourth card. Retry: « Pas encore. Les poussins se cachent sous les ailes de leur maman : qui arrive juste avant ? ». `gs0114-2` unchanged (Sara is already an in-story choice). |
| J2-10 | MINOR | not | Grade differentiation of `ms0128-1`, `ms0113-2`, `ms0115-2` not redesigned in this pass: each needs a new question with new neutral pictures. Left for the next content round. |
| J2-11 | MINOR | fixed | `gs0112-2` cards: yellow 5 from 4 / orange 7 (a), yellow 3 / orange 5 from 2 (b), yellow 6 from 1 / orange 4 from 5 (c, answer). Every card now has at least one ribbon off the line, so the answer is not the odd layout. Two new local cards added, two unused ones dropped. Rendered and looked at (`local-art-v3`). |
| J2-12 | MINOR | fixed | `ms0127-3` intro picture is now Oka waving, not a rectangle. |
| J2-13 | MINOR | fixed | `ps0127-1` help: « Regarde chaque animal : lequel a un bec et des plumes, comme le poussin ? » |
| J2-14 | MINOR | fixed | `ps0128-1` intro introduces « Sara, la petite fille de la maison » and « sa grand-mère ». |
| J2-15 | MINOR | fixed | `gs0126-1`: « le sac » replaced by « les sandales » (`P04-ART-B2-GS-SANDALS`); positive updated. |
| J2-16 | MINOR | fixed | `ms0119-2` help « Qu’est-ce qui vient après deux « boum » ? », retry « … Qu’est-ce qui vient ensuite ? »; `gs0105-1` « Ce sont les vacances ». |
| J2-17 | MINOR | fixed | `make-local-art.py`: for January POS cards only, the chick sprite is keyed with a tighter threshold (no hole in the head) and its pale ground matte is removed. Earlier months' cards render unchanged. ON and UNDER chair cards re-rendered and looked at. |

## Corrections to the round-1 disposition (`AI-REVIEW-1-DISPOSITION.md`)

Round 2 could not confirm four claims. They were over-claimed; the corrected status is:

| Round-1 row | Claimed | Correct status at end of B1 | Now (B2) |
| --- | --- | --- | --- |
| J1-12 | fixed | partly: `ms0105-2` kept October's prompt and answer, `gs0105-1` reused November's three cards (J2-7) | partly (see J2-7: routes and `ps0106-2` remain) |
| J1-15 | fixed | partly: letter labels followed the answer order (J2-2) | fixed (J2-2) |
| J1-17 | fixed | partly: the replacement repeated Oct `ms1020-1` and used an ambiguous portrait (J2-5) | fixed (J2-5) |
| « Near-duplicates … final run has no hit » | no hit | true only of the narrow rule then in place; `gs0127-1`, `ms0126-1/2`, `ms0128-2`, `ms0129-2` were near-repeats | the widened rules report them on the B1 content and pass after B2 |
