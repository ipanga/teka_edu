# November 2026 V2 package: authoring guide

Written 2026-12-07 by Claude Code for the owner-authorized November production (local only, nothing published).
Everything authored with this guide is **drafted**; after the validator passes, **technically validated**. Nothing is
AI-reviewed yet (two fresh-context rounds are planned before any picture or audio is generated), educator-reviewed,
listened to, rights-cleared or approved.

**Binding base:** every rule of `docs/v2-december/AUTHORING-GUIDE.md` (content rules) and of
`docs/v2-october/AUTHORING-GUIDE.md` (October rules, sounds and phonemes, mistakes found by both December reviews)
applies unchanged. This file lists only what differs for November.

## Inputs and workflow

| What | Where |
| --- | --- |
| Slot plan (exact title, objectives, kinds, intent, media idea) | `docs/v2-november/COVERAGE.tsv`; rationale `CURRICULUM-MAP.md` |
| Pictures | library `docs/v2-december/media/illustration-library.tsv`; December new art `content/v2/december/illustration-requests.json`; October new art `content/v2/october/illustration-requests.json`; November new art `content/v2/november/illustration-requests.json` (generated: never edit by hand) |
| View a picture | `python3 -B docs/v2-october/tools/show-art.py --out <scratch dir> <mediaId>[@version] …` |

1. Write `content/v2/november/<date>/<GRADE>.json` as `{"fixture": {"grade", "plannedDate", "lesson": {...}}}`.
2. `python3 -I docs/v2-october/tools/fill-media.py --month november <file>` (ids `LSN2-<G>-11NN`,
   audio `MED2-NOV-V-<G>-<MMDD>-<n>-<ROLE>`).
3. `node_modules/.bin/tsx scripts/v2/month.ts november full 2>&1 | grep '/<GRADE>'`: fix every issue of your slots.
   The validator refuses a title or a scored item set (kind + pictures + right answer) already used in September,
   October, December or elsewhere in November.

## New pictures

Reuse first (library, December, October). Then local cards:
`python3 -I docs/v2-october/tools/add-art.py --month november --grade <G> --slot <date>/<G> MED2-NOV-ART-<NAME> …`.
A local name that already exists in October or December is refused: reuse that id (same name = same picture).
Grammar: `docs/v2-october/tools/art_grammar.py` (all October kinds, plus November kinds):

- `PAT-<LETTERS>-<A>-<B>[-<C>]`: pattern strip, letters A/B/C, X = empty dashed place, 3–8 places; tokens are sprite
  codes (`SPRITES`: e.g. BANANA, MANGO, LEAF, FLOWER, REDBALL, BLUEBALL, YELLOWBALL, STARHAT, ROUNDHAT, CUP, SHELL,
  PEBBLE, BUTTON). E.g. `MED2-NOV-ART-PAT-ABABAX-BANANA-MANGO`.
- `DOTS-<n>`: dot card (dice layout to 6, two rows of five above).
- `SPLIT-<SPRITE>-<a>-<b>`: a items left, b items right of a dashed line (composition).
- `POS-<ITEM>-<ON|UNDER|NEXT|IN>-<SUPPORT>`: supports CHAIR, TABLE (ON, UNDER, NEXT), BASKET, BUCKET, BOWL (ON, NEXT,
  IN), BOOK (ON). Same sizes in the whole series, so only the relation differs.
- `SEQ-<S1>-<S2>[-<S3>[-<S4>]]`: library scenes side by side (codes in `SCENES`: WAKE, BREAKFAST, SWEEP, SNACK,
  HOMEDUSK, SLEEP, TAKE, FILL, CARRY, POUR, WASH, EAT, CLEAR, SCHOOL, SUPPER, PYJAMA, CHILDWAKE, CHILDSLEEP).
- October kinds still usable with the NOV prefix when the October id does not exist: ROW, STRIP, NUMSTRIP, COLL, SIL,
  SHAPE, LETTER, CONFIG, MAP-MARK / MAP-ROUTE (on the October courtyard plan).

AI pictures (genuinely new scenes only, keep the number low): `add-art.py --month november --grade <G> --slot … --ai
MED2-NOV-ART-<G>-<NAME> --aspect square|wide --alt "…" --brief "…"`. A lesson using requested AI art is valid now and
`WAITING_FOR_ILLUSTRATIONS` until the picture exists and is checked.

## The two November stories (shared AI scenes, already requested; tell them with exactly these facts)

**« La chèvre de Nino »** (`MED2-NOV-ART-GS-GOAT-TIE`, `-GOAT-GARDEN`, `-GOAT-CHASE`, `-GOAT-BACK`):
1. Le matin, Nino attache sa chèvre à un piquet, près de la maison. Près du piquet, il y a peu d’herbe.
2. La chèvre a faim. Elle tire, la corde se détache. Elle va dans le potager et mange les feuilles.
3. Nino et sa grande sœur Sara courent dans la cour pour l’attraper. Sara lui barre le chemin, Nino attrape la corde.
4. Nino ramène la chèvre près de la maison et lui donne de l’eau. Sara caresse la chèvre.

**« Le linge et la pluie »** (`MED2-NOV-ART-GS-WASH-HANG`, `-WASH-CLOUDS`, `-WASH-RUN`, `-WASH-FOLD`):
1. Il fait soleil. Sara et sa grand-mère étendent le linge sur la corde.
2. De gros nuages gris arrivent. Sara montre le ciel à sa grand-mère.
3. Les premières gouttes tombent : elles décrochent vite le linge.
4. Dans la maison, elles plient le linge sec. Dehors, il pleut.

Questions must be answerable from the heard story, never from what only one picture shows; pictures of a set share
style and weight (all four scenes of one series, or all portraits).

## November-specific rules

- **Sounds (ART.SND, owner rule 2026-12-06).** Audio is Piper TTS. Scored ART.SND items use only **spoken
  onomatopoeia framed as a voice imitation** (« Écoute la voix qui imite le tam-tam : boum, boum. »): conventional
  animal calls (PS) and voice-named sound sequences (MS/GS patterns). No scored item needs a real sound, a pitch,
  loudness or tempo difference (TTS cannot carry them reliably): those go to guided practice with the adult (claps,
  voice, body) and to `docs/v2-november/media/sound-needs-<GRADE>.tsv`
  (`slot\tactivityKey\trole\tkind\tspec`, kind `phoneme` or `environmental`) as wanted upgrades. Write onomatopoeia
  as real syllables (« boum », « ding », « tchic », « cui-cui », « bêê », « ouaf », « cot-cot », « miaou »); no « sss »,
  « mmm », no letter strings, no ellipses « … ».
- **Phonemes (GS PHON).** Whole model words only (« commence comme « balle » »), rhymes, syllables of words. November
  GS target: [b] (« balle »), plus rhymes and syllables; December owns [s] and « ch ». If an intro would really be
  better with an isolated phoneme, record it in sound-needs (kind phoneme) and keep the word design.
- **Letters (GS).** November practises N and U (new) in capital and lower-case print, with October's I T E F H as
  distractors or review; December owns A O M L S R; no cursive card exists.
- **Numbers.** PS ≤ 3 (4 when ready), MS ≤ 6, GS ≤ 10. MS « 5 across word, dots and numeral »: numerals are December
  `MED2-DEC-ART-NUMERAL-n`. compare_quantities and match_equal_sets use library quantity aliases (`*-N-COMPACT|SPREAD`,
  …) only; no answer may be the only group with a different layout (compact vs spread) or a different sprite.
- **Quantity-model pictures (validator rule `media_definition_conflict`, written here after AI review round 1).** A
  quantity alias (`<X>-N-COMPACT|SPREAD`) is drawn by the player from its style-master sprite (`<X>`, e.g.
  `MED2-PILOT-ART-SHELL` for `MED2-PILOT-ART-GROUP-*`). Within one month a style master must **not** also be used as a
  direct picture (intro, choice, group, item, step): `fill-media.py` stops with « is both a style master and a direct
  picture » and the validator reports `media_definition_conflict`. Use another picture of the same object (e.g.
  `PILOT-ART-OKA-WAVE` or an `*-ITEM` card) for intros. `build_collection` also requires the model quantity to equal the
  target count.
- **Two-choice retries.** With two choices, the retry only plays after the wrong one: describe « cette file / cette
  image » (the one chosen), never « l’autre ».
- **Help and retry stay on the skill.** Phonology and sound items: repeat and contrast the heard words or sounds,
  never a meaning cue (« un légume », « a des cornes »). Order tasks: the help asks (« Qu’est-ce qui vient en
  premier ? ») and the retry keeps at most one anchor, never the whole sequence. Story items: no answer, pronoun or
  relation cue in the intro or help of the same activity. Sort groups are told apart by their picture (or the intro
  says which picture is which group), never by a printed label alone.
- **Patterns (PS AB first; MS AB/AAB/ABB; GS AAB/ABC and structure transfer; growing patterns are GS only).** During
  the question only the choices are visible: either say the motif aloud in the prompt (« Écoute : banane, mangue,
  banane, mangue. Qu’est-ce qui vient après ? ») or make the strips themselves the choices.
- **Positions (PS SPACE).** Use the POS series only (same item, same support, only the relation changes). Words:
  « sur », « dans », « à côté de » (« sous » may appear as a distractor relation, it is not an objective word yet).
- **Mastery claims.** Digital activities never claim mastery of physical, oral or social skills: P objectives are
  `guided_practice` with an adult, never judged, and the parent summary says the application does not observe them.
- **Mix.** Use every kind listed for the slot; keep listen_and_choose below about 60 % of a grade's activities where
  the row allows other kinds. 3 activities per lesson (2 allowed only for guided-only lessons).
- **Checklist before running the validator** (both December reviews + October review): no answer word in the intro of
  the same activity; no answer that alone differs by colour, size, style, layout or drawing source (AI vs library vs
  local card); no child picture as the only odd one among objects; help counts on (« Tu en as déjà trois : quatre,
  cinq. ») rather than to the total; no « il n’y en a plus », no spoken « plus » that can mean « no more »; no « Regarde
  la file » when the file is not a choice; labels short (≤ 18 characters for sort cards; positional labels « première
  image » when a noun label would give the answer); parent summary rewritten to match the final activities, ends
  « C’est facultatif. »; no « seulement » / « le plus » unless the pictures support it; help never steers to a wrong
  choice; retry « Pas encore. … » with a next clue.
