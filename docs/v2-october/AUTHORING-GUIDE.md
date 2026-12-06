# October 2026 V2 package: authoring guide

Written 2026-12-06 by Claude Code for the owner-authorized October content phase (local production only, nothing
published). Everything authored with this guide is **drafted**; after the validator passes, **technically
validated**; after a fresh-context AI review, **AI-checked only**. None of it is educator-reviewed, listened to,
rights-cleared or approved.

**Binding base:** every rule of `docs/v2-december/AUTHORING-GUIDE.md` ("Content rules": shape, child-facing French,
demonstration, every clue needed, choices, feedback, guided practice, parent summary, culture and safety, quantities,
ids) applies unchanged. This file lists only what differs for October and the mistakes December's AI review found.

## Inputs

| What | Where |
| --- | --- |
| Slot plan (title copied exactly, objectives, kinds, intent, media idea) | `docs/v2-october/COVERAGE.tsv`; rationale `docs/v2-october/CURRICULUM-MAP.md` |
| Objectives (statement, mode O/P/X, October role) | `content/v2/foundations/cycle1-objectives.json` |
| Library pictures (exact id, **version**, alt text) | `docs/v2-december/media/illustration-library.tsv` (pilot pictures are version 2) |
| December new pictures, reusable (candidates) | `content/v2/december/illustration-requests.json` (`MED2-DEC-ART-*`, version 1, status not `rejected`) |
| October new pictures | `content/v2/october/illustration-requests.json` — generated, never edit by hand: add with `docs/v2-october/tools/add-art.py` |
| Schema | `src/shared/contracts/v2/pilot.ts` |
| Examples | `content/v2/october/2026-10-01/PS.json`; December `content/v2/december/*/*.json`; September `content/v2/september/*/*.json` |
| View any picture | `python3 -B docs/v2-october/tools/show-art.py --out <scratch dir> <mediaId>[@version] …` then open the PNG |

## Workflow per lesson

1. Write `content/v2/october/<date>/<GRADE>.json` as `{"fixture": {"grade", "plannedDate", "lesson": {...}}}`.
2. `python3 -I docs/v2-october/tools/fill-media.py <file>` (lesson id `LSN2-<G>-10NN`, audio ids
   `MED2-OCT-V-<G>-<MMDD>-<n>-<ROLE>`, media requests with alt text copied from the source).
3. `node_modules/.bin/tsx scripts/v2/month.ts october full 2>&1 | grep '/<GRADE>'` and fix every issue of your slots.

October's validator adds two rules to December's: a lesson **title** already used in September or December (or
elsewhere in October) is refused, and so is a **scored item set** (same kind, same pictures, same right answer)
already used in September, December or elsewhere in October. Reusing pictures is fine; reusing a question is not.

## New pictures

Reuse first (library, then December's new art). Then:

- **Local deterministic cards** (no AI, rendered by `docs/v2-october/tools/make-local-art.py`): add with
  `python3 -I docs/v2-october/tools/add-art.py --grade <G> --slot <date>/<G> <id> …` — the alt text and brief come from
  the id grammar (`docs/v2-october/tools/art_grammar.py`, read its docstring and `SPRITES`):
  - `MED2-OCT-ART-ROW-HEN-DOG-CAT-GOAT-TURTLE` — animals in a row from a pennant (first = next to the pennant, left);
  - `MED2-OCT-ART-STRIP6-OKA-3` — 6 empty boxes from a pennant, Oka in the third;
  - `MED2-OCT-ART-NUMSTRIP10-GAP-7`, `MED2-OCT-ART-NUMSTRIP6-OKA-2` — numeral strips with a gap / Oka above a number;
  - `MED2-OCT-ART-COLL-CHICK-3` — exactly 3 chicks (exact-count collection for listen_and_choose / sort items;
    compare_quantities and match_equal_sets keep using the library quantity aliases `*-N-COMPACT|SPREAD`);
  - `MED2-OCT-ART-SIL-CUP`, `…-SIL-CUP-SMALL` — silhouette (flat dark colour) of a library object;
  - `MED2-OCT-ART-SHAPE-TRIANGLE-ORANGE-BIG-TURNED` — shape cards (CIRCLE SQUARE TRIANGLE RECTANGLE; RED BLUE YELLOW
    GREEN ORANGE PURPLE; optional -BIG/-SMALL; -TURNED (square on a point, triangle point down, rectangle standing) or
    -SIDE for triangles);
  - `MED2-OCT-ART-LETTER-T-CAP`, `…-LETTER-T-LOW` — print letter cards (capital / lower case);
  - `MED2-OCT-ART-CONFIG-CART-NO-WHEEL` — configurations TREE, CART, BOAT, ROCKET, SNAIL, complete or with one part
    missing (dashed outline): see `CONFIGS`;
  - `MED2-OCT-ART-MAP-MARK-TAP`, `MED2-OCT-ART-MAP-ROUTE-HOUSE-GATE` — overlays on the AI courtyard plan
    `MED2-OCT-ART-GS-COURTYARD-PLAN` (landmarks HOUSE, TREE (manguier), TAP, GATE, GARDEN (potager), HENHOUSE).
  Numerals 1–10 exist already (`MED2-DEC-ART-NUMERAL-n`); December shape and letter cards (A O M L S R) are reusable.
- **AI pictures** (genuinely missing original art): `add-art.py --grade <G> --slot … --ai MED2-OCT-ART-<G>-<NAME>
  --aspect square|wide --alt "<French alt>" --brief "<English brief>"`. The brief states the subject, framing, what
  must be visible, what must **not** appear (no text, no extra objects that could be a second answer, no other child
  doing the scored action), and the series it belongs to (same child, same framing across a set). Keep the number
  low; a lesson using requested AI art is valid now but is `WAITING_FOR_ILLUSTRATIONS` until the picture is generated
  and checked.
- If two agents need the same picture, use the same id (local ids are shared; same id = same picture).

## Mistakes December's AI review found (do not repeat; `docs/v2-december/AI-REVIEW-FINDINGS.md`)

- The intro text or picture names or shows the answer of the same or a later activity (the validator catches pictures,
  not words: check the words yourself; e.g. never say « il en manque deux » when the answer is two).
- The answer is the only picture with a child / the only big shape / the only thin-stroke card: every choice must have
  the same visual weight, style, size and number of characters; only the tested feature may differ.
- A sense or action picture that also fits another prompt (child looking at a bird while « listening »). Open the
  pictures you use (show-art.py) when people or actions are involved.
- Help text that steers to a wrong choice; « seulement » or « le plus » when the picture does not support it.
- Prompts that say « Regarde la file » when no file is on screen: during the question only the **choices** are visible
  (the intro picture is shown before, and again only on request). Anything the child must look at to answer must be
  inside the choice pictures (e.g. rows and strips as choices).
- Growing patterns for MS (GS only), « le chiffre dix » (10 is a number), labels longer than ~18 characters on sort
  cards (« les coquillages » overflowed): keep `labelFr` short.
- Sound notation for TTS: no « sss », « mmm », « [s] », « p » alone, letter-by-letter strings or ellipses « … ».

## October-specific rules

- **Sounds, phonemes, letters (owner rule 2026-12-06).** Distinguish spoken instructions, letter names, phonemes,
  syllables, spoken onomatopoeia and real environmental or animal sounds. TTS may speak words, syllables of words
  (« pa-pillon » written as separate syllables only when segmentation is the task: « pa, pi, llon »), letter names
  (GS LET: « la lettre T »), and onomatopoeia clearly framed as a voice imitation. Where the objective needs an
  **isolated phoneme** or a **real sound**, do not write it as a spoken name: design the scored item on whole words
  (« Quel mot commence comme « poule » ? », rhymes), and record the wanted sound in
  `docs/v2-october/media/sound-needs-<GRADE>.tsv` (columns `slot\tactivityKey\trole\tkind\tspec`; kind
  `phoneme` or `environmental`; spec = exactly what a human must record, e.g. « isolated /p/ unvoiced bilabial burst,
  no schwa, 3 repetitions, 150 ms apart »). No October activity may require a real environmental sound to be answered.
- **Letters (GS).** October letters: I, T, E, F, H (+ U, P if needed); December owns A O M L S R. Print capital and
  lower case only (no cursive card exists).
- **Initial sounds (GS).** October: rhymes, [p] and [m] by model words; December owns [s], « ch ».
- **Ranks and strips.** « premier » = the one touching the pennant on the left; say it in the intro of the first ORD
  lesson. Rows and strips are choices, so the child sees them while answering.
- **Silhouettes (PS SHAPE).** A silhouette is introduced as « l’ombre » in speech (« Voici l’ombre de la tasse »).
- **Exact numbers.** PS ≤ 3 (4 when ready), MS ≤ 6, GS ≤ 10, as December.
- **No December or September question again.** Different pictures for the answer, different distractor sets, new
  sentences. Same picture may come back in a new question.
- **Mix mechanics.** Use every kind listed for the slot; across your grade's month, keep listen_and_choose below about
  60 % of activities where the row allows other kinds.

## December second review round (commit 2900ade on claude/v2-phase06-candidate): also avoid

- An answer that is the only choice differing in colour or size.
- Intros that use « il n’y en a plus ».
- Help texts that count to the total instead of counting on.
- A picture with a child as the only odd-one-out among object pictures.
