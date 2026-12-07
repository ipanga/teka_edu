# January 2027: disposition of AI review 1 (phase B1)

Source: `AI-REVIEW-1.md` (commit 87a5dda), 51 findings: 6 BLOCKER, 17 MAJOR, 28 MINOR.

The author applied these corrections (Claude Code, phase B1, 2026-12-07). This is **not** an independent review. Each
row says what changed. Whether a change is pedagogically adequate is for the next reviewers to decide. « Fixed » means
the cited defect is no longer present in the cited items. « Partly » and « Not » rows explain what remains.

Totals: **fixed 45, partly 6, not 0.** By severity:

- BLOCKER: 6 fixed.
- MAJOR: 14 fixed, 3 partly (J1-7, J1-22, J1-23).
- MINOR: 25 fixed, 3 partly (J1-26, J1-39, J1-40).

## Rows

| ID | Sev. | Disposition | What changed / why |
| --- | --- | --- | --- |
| J1-1 | BLOCKER | fixed | `ps0105-1` now asks for the watering-can silhouette among bowl / watering can / small umbrella. Help, retry and positive rewritten; none describes a feature only the answer has. |
| J1-2 | BLOCKER | fixed | The `ms0115-1` narration now tells that Sara calls her grandmother. `ms0115-2`'s retry no longer names anyone. |
| J1-3 | BLOCKER | fixed | The `gs0114-1` narration now includes the grandmother. `gs0114-2`'s intro is neutral and asks « Qui Sara appelle-t-elle ? » on what was just heard. |
| J1-4 | BLOCKER | fixed | The `ms0118-3` intro models a different quantity (« deux et encore un : trois »), not the asked result. |
| J1-5 | BLOCKER | fixed | The `gs0126-3` intro and help no longer describe the letter's strokes or say its name. Choices are now M / T / S (validator: the earlier F / E / T set was one choice from an October item). |
| J1-6 | BLOCKER | fixed | `gs0122-3` was redesigned as a sort_by_group « au début de sa vie / déjà grand » (stages, not needs). The intro no longer contains the answer. |
| J1-7 | MAJOR | partly | `ps0113-1/2` and `ps0129-1` now show the start state as the intro picture (`COLL-TOMATO-2`, `COLL-LEMON-3`, `COLL-MANGO-1`). The helps ask to count all items, not to count on. The change itself is still only spoken: no picture shows the added item. Educator review should judge whether this is enough for PS. |
| J1-8 | MAJOR | fixed | The `ps0119-2` retry no longer uses « plus ». |
| J1-9 | MAJOR | fixed | `ps0119-1` now compares bananas, 2 spread vs 3 compact, with new texts. The strengthened validator finds no repeat or near-repeat. |
| J1-10 | MAJOR | partly (amended in phase D; first claimed « fixed ») | `gs0128-1` became the route manguier → potager, but 2 of its 3 cards were October `gs1008-3`'s (AI-REVIEW-2 J2-8, AI-REVIEW-3). Phase D: `gs0128-1` is now manguier → portail on three January route cards whose routes no earlier month showed (`JAN-ART-MAP-ROUTE-TREE-HOUSE`, `-TREE-GATE`, `-GATE-HOUSE`; two of them are also distractors in the vacation lesson 01-07); see `AI-REVIEW-3-DISPOSITION.md`. |
| J1-11 | MAJOR | fixed | `ms0127-2` is now the boat with its hull missing (`OCT-ART-CONFIG-BOAT-NO-HULL`). The answer is the rectangle among triangle / circle / rectangle. The intermediate draft had the wrong key (circle); this was corrected. |
| J1-12 | MAJOR | fixed | All five were redesigned. `ps0105-1`: see J1-1. `ps0106-1` asks which body part strokes the cat (the hands). `ms0105-2` asks for the cylinder among ball / rectangle / cylinder. `gs0105-1` asks for n among m / u / n. `gs0108-2` asks what rhymes with « fourchette » (chaussettes). The validator now checks this class mechanically (see below). |
| J1-13 | MAJOR | fixed | The `ms0106-1` help no longer gives the number. |
| J1-14 | MAJOR | fixed | The `ms0118-1` help keeps the strategy (« garde trois dans ta tête… ») and does not end on the result. |
| J1-15 | MAJOR | fixed | The `ms0111-3` labels are now « ruban A / B / C ». |
| J1-16 | MAJOR | fixed | The `ms0112-1` labels are now ordinal (« première carte… »). |
| J1-17 | MAJOR | fixed | In `ms0128-2`, the « graine » (kidney bean) item was replaced by « bol ». |
| J1-18 | MAJOR | fixed | The `ms0128-1` intro retells the story. The item is now « qui couve les œufs ? » (poussin / poule / chat), answerable from that retelling. |
| J1-19 | MAJOR | fixed | `gs0113-3` is now a listen_and_choose on the bean stages (seed / plant with pods / young plant). `SAND-PATH` and the wilt item were removed. COVERAGE mechanic and intent were updated. |
| J1-20 | MAJOR | fixed | The `gs0126-1` intro models « maman / moto » and « soleil / salade ». No sort item is in the intro. |
| J1-21 | MAJOR | fixed | The `gs0127-1` intro uses « quatre » and `NUMERAL-4`. The items go to 7 / 9. |
| J1-22 | MAJOR | partly | The needs items are now stage or recognition items: `gs0113-3`, `gs0122-2` (first thing out of the seed), `gs0122-3` (start of life / grown), `ps0127-1` (what the chick becomes) and `ps0114-2` (goat / turtle across depictions). Animal food appears only as counting context in `ps0127-2/3` (MAT.CARD). `gs0113-2` (living / not living) is **kept scored** under VIV.LIFE.GS.01 « sort justified examples ». That needs an educator or owner decision. |
| J1-23 | MAJOR | partly | The five items were redesigned onto whole-word contrasts with different vowels or lengths: `ps0115-1` balle / bol, `ps0115-2` chat / chaussettes / chapeau, `gs0108-3` final vowel of seau / scie, `gs0126-1` initial m / s, `gs0126-2` initial t vs m / ʃ. Human recordings stay listed in `needs-sound-asset.tsv`. The items stay scored and remain under the French-listening gate: no automated check replaces listening. |
| J1-24 | MINOR | fixed | `ps0115-1/2` use neutral prompts and labels. `ps0112-2` asks « Qui reste sur les œufs… ? ». `gs0114-1` says « Touche cet animal ». |
| J1-25 | MINOR | fixed | The `ps0112-1` help no longer says « des petits ». |
| J1-26 | MINOR | partly | Helps were rewritten in `ps0114-1` (now the bird silhouette), `ps0122-1/2`, `gs0127-3` and `ms0105-2` (redesigned). The `ps0122-1` **retry** still names the handle after a wrong tap. This is kept as a scaffold after a miss; reviewers may disagree. |
| J1-27 | MINOR | fixed | The `ps0111-2` retry was rewritten. |
| J1-28 | MINOR | fixed | The `ps0106-3` motif is now AB (tape / marche). |
| J1-29 | MINOR | fixed | The `ps0126-3` scene was reworked, so the child now tells an adult. `ps0126-2` now asks which part sees the chicks run (sight), not a protection routine. |
| J1-30 | MINOR | fixed | `ps0125` is retitled « Bêê, ouaf ! ». The intro speaks of farm animals. COVERAGE was updated. |
| J1-31 | MINOR | fixed | COVERAGE for PS 01-29 now says « build two ». |
| J1-32 | MINOR | fixed | In `make-local-art.py`, for January ids only, a NEXT item beside a table sits clear of the table edge. Re-rendered in `local-art-v2/`; BALL / BANANA / CAT-NEXT-TABLE were looked at. |
| J1-33 | MINOR | fixed | Intro pictures now match the text: `ps0114-1` hen silhouette, `ps0122-2` SIL-LEAF, `ps0106-2` CHILD-LISTENS, `ms0106-3` OKA, `ms0127-1` triangle, `gs0115-1` complete snail (`JAN-ART-CONFIG-SNAIL`), `gs0127-1` NUMERAL-4. |
| J1-34 | MINOR | fixed | The `ms0113-2` intro was changed so it no longer defines « à côté » before a « sur » item. |
| J1-35 | MINOR | fixed | The step cards of `ms0108-3`, `gs0121-3` and `ms0121-2` were aligned with their prompts. |
| J1-36 | MINOR | fixed | `ms0114` now uses « mou / dur ». The title is « Mou ou dur ? ». |
| J1-37 | MINOR | fixed | The whistle is now « tuiit » in `ms0119-2` and in `ms0108-1`. |
| J1-38 | MINOR | fixed | The `ms0125-1` intro no longer gives the model's count. |
| J1-39 | MINOR | partly | `ms0126-1/2` now require inference (a dark room / a drum behind the house). `gs0120-2` asks « Qui appelle la grand-mère à l'aide ? ». `gs0107-1` uses a different route (TAP-HOUSE). Whether the grades are differentiated enough is a pedagogical judgement left to the reviewers. |
| J1-40 | MINOR | partly | `ms0118-1/2/3` have start-state intro pictures (`COLL-MANGO-3`, `COLL-TOMATO-5`). The prompt is « Touche l'image de toutes les mangues ». `ms0125-3` remains a spoken problem with a basket intro picture. |
| J1-41 | MINOR | fixed | `ms0128-1` was redesigned (see J1-18). The help asks who sits on the nest at the start of the story. |
| J1-42 | MINOR | fixed | `ms0129` is retitled « Au revoir janvier : longueurs et outils ». |
| J1-43 | MINOR | fixed | `ms0107-1/2` no longer use « poule ». The `ms0128` summary tells the adult that one claps the syllables heard aloud. |
| J1-44 | MINOR | fixed | The chicks' grains are maize (`COLL-GRAIN-3…6`, library `P04-ART-B2-PS-GRAIN`) in `gs0118-2/3` and `gs0129-1`. The `COLL-SEED-*` requests were removed. The HEN-FEED brief now specifies maize grains. |
| J1-45 | MINOR | fixed | The `gs0105-3` pairs are now A / E / R (capital and lower case differ). |
| J1-46 | MINOR | fixed | `gs0114` is retitled « Le chat près du nid ». The COVERAGE intent now matches the items. |
| J1-47 | MINOR | fixed | The `gs0115-3` distractors are complete rockets with a wrong-coloured part (`CONFIG-ROCKET-WRONG-NOSE` / `-WRONG-FINS`, new local cards, looked at). Retitled « Le chariot, l'arbre et la fusée ». |
| J1-48 | MINOR | fixed | The `gs0120-3` adult prompt adds the contrast pair « La poule picore » / « La boule roule » said in connected speech. The activity is still guided and not scored. |
| J1-49 | MINOR | fixed | `gs0122-2` is now « what comes out of the seed first » (plant with pods / sprout / young plant). The wilted plant was removed, and `BEAN-WILTED` was dropped from the request. |
| J1-50 | MINOR | fixed | In `gs0126-1`, « marmite » was replaced by « mains ». |
| J1-51 | MINOR | fixed | The `ps0114-2` intro no longer says « respire ». |

## Rescan by defect class (all 57 lessons)

Each class was rescanned after the fixes above. Further instances were fixed.

- **Help / intro / label giving the answer.** A mechanical scan checked whether the answer word of a listen_and_choose item is named in the intro or help and no distractor is. It also checked sort and order intros for item names, and labels for meaning (ordinal or neutral labels for picture cards).
  - Fixed: `ps0112-2` (intro said « l'histoire de la poule »), `ps0126-2` (help « ferme les yeux ») and `ms0126-1` (help said « odeur »).
  - Remaining hits are by design: narrations that are the stimulus of a recall or ordering item (`gs0107-3`, `ms0115-1`, `gs0120-1`, `gs0114-1`).
- **Near-duplicates of earlier months.** These are now validator rules (below). The first run flagged real near-repeats beyond the review, which were redesigned:
  - PS: `ps0106-1`, `ps0119-1`, `ps0125-1/2`, `ps0126-2`, `ps0127-1`.
  - MS: `ms0105-2`, `ms0106-2`, `ms0108-1`, `ms0112-3`, `ms0126-1/2`, `ms0127-1/2`.
  - GS: `gs0105-2`, `gs0106-3`, `gs0108-1`, `gs0111-2/3`, `gs0126-3`, `gs0128-1`.
  - The final run has no hit.
- **Evidence-mode mismatch.** See J1-22. Needs and diet are no longer scored. `gs0113-2` awaits a decision.
- **TTS standing in for the sound taught.** See J1-23. Every scored phonology item now rests on whole-word contrasts. Instrument and animal items use voice imitation, as before, with real recordings listed.
- **Story facts not heard by that grade.** Each story item was checked against the narration that grade hears in the same activity or lesson: `ps0112-1/2`, `ms0115-1/2`, `ms0128-1`, `gs0114-1/2`, `gs0120-1/2`. No item now depends on a fact told only on another grade's day.

## Validator change (`scripts/v2/month.ts`, January only: `nearDuplicates: true`)

- `scored_item_near_duplicate_of_other_month` / `scored_item_near_duplicate_repeated` flag an item that has the same scored signature as one from September to December, or as another January item. The comparison ignores:
  - the month or batch prefix;
  - the layout words COMPACT / SPREAD / TURNED / SIDE / SMALL / BIG / NEW;
  - colour, for SHAPE and RIBBON cards.
- `scored_item_one_choice_from_other_month` flags a listen_and_choose item with 3–4 choices that matches an earlier-month item on all of these:
  - the same loosened answer;
  - at most one loosened choice different;
  - a prompt sharing at least 60 % of its content words.

  The prompt test keeps different questions on the same familiar pictures (animals, body parts, portraits) apart.
- Unit test in `tests/unit/v2-january.test.ts`, using a fake December file:
  - a recoloured copy gives the near-duplicate issue;
  - one swapped distractor gives the one-choice issue;
  - the same swap with a different question gives none.
- October, November and December are validated unchanged (the rule is off for them).

## Media requests after B1

- AI requests: 9 (BEAN-WILTED dropped), one batch B01-GS. Regenerated `ILLUSTRATION-REQUEST.md` /
  `illustration-request.json`; prompt and references in `teka_edu-evidence/v2-january-2027/illus-batch-v2/`.
  Nothing generated.
- Local cards: 109 rendered to `local-art-v2/` (exit 0). Added: COLL-GRAIN-3…6, CONFIG-ROCKET-WRONG-NOSE / -FINS.
  Removed: COLL-SEED-3…6 and the three orange SHAPE cards.
- Sound needs: 17 rows. Rows were updated for `gs0108-3`, `ms0108-1`, `ps0115-1/2`, `ps0125-1`, `gs0126-1/2` and `ms0119-2`.
