# January 2027 V2 package — status (phases A, B1, C1, B2, D, C2)

Branch `claude/v2-january-2027` (local, from 54850b8, never pushed). Owner authorization 2026-12-07: local production
of January 2027 only. **Levels reached: drafted / technically validated / AI-reviewed in three fresh-context rounds
(round 3 a verification pass), each answered by the author (not independently re-checked after phase D) / NOT
human-reviewed / rights open.** Media are local candidates: 9 AI pictures and 119 rendered cards, 792 Piper clips
nobody has listened to, media root `media-root-v1`. Nothing published, released, deployed, migrated or pushed.

## Done (phase A, 2026-12-07)

- **Calendar:** `learningDayRefusal` on `calendar-drc-2026-2027.json` gives 19 eligible dates (5–8, 11–15, 18–22,
  25–29 January 2027) → 57 assignments. 1 and 4 January: statutory holidays; 16–17 January: weekend. 5–8 January
  (`vacances-t1`) are **optional vacation activities** (owner decision), recorded in `CURRICULUM-MAP.md`.
- **Validator config:** `scripts/v2/month.ts` `january` (2027-01, code JAN, batches 4/5/5/5, reuses December, October
  and November art, title / scored-item duplicate check against September–December). New
  `tests/unit/v2-january.test.ts` (dates across the year boundary, batches, matrix, ids, duplicates, reuse). The
  October test's unknown-month probe now uses `february`.
- **Shared tools** (`docs/v2-october/tools/*`): `--month january` (year 2027); new local kinds `RIBBON-<COL>-<n>` and
  `RIBBONS-<C><n>[S<s>]-…` (lengths on a 10-case track from a start line); November media root added to the
  read-only lookup roots; January series references in `write-illustration-request.py`. October, November and December
  validators still pass.
- **Plan:** `COVERAGE.tsv` (57 rows) and `CURRICULUM-MAP.md`. January non-X objectives all assigned: **PS 19, MS 22,
  GS 22**; each one also on a non-vacation date. February objectives and the January lessons that prepare them are
  listed in the map (including the ones January does not prepare directly).
- **Lessons:** 57 drafted with the seven existing mechanics, 169 activities.

| Grade | Activities | listen_and_choose | Others |
| --- | --- | --- | --- |
| PS | 56 | 33 (59 %) | guided 12, sort 4, build 3, match 2, compare 2 |
| MS | 56 | 32 (57 %) | guided 9, sort 8, build 2, compare 2, order 2, match 1 |
| GS | 57 | 34 (60 %) | sort 8, order 8, guided 5, build 2 |

  Guided-only lessons with two activities: PS 01-20, MS 01-21.
- **Pictures:** 370 distinct pictures.
  - 250 reused: library 88 (P04 69, PILOT 16, P05B 3), October 83, November 44, December 35.
  - 110 new local deterministic cards (collections, positions, pattern strips, ribbons, shapes, configurations, rows,
    silhouettes, a dot card, a split card), rendered to `teka_edu-evidence/v2-january-2027/local-art-v1/`
    (`local-art-v1.exit` = 0); contact sheets `contact-sheets-v1/` (6 sheets) looked at.
  - 10 new AI scenes, **requested only**: the story « Les poussins de la poule » (HEN-NEST, HEN-HATCH, HEN-FEED,
    HEN-CAT), an egg card (EGG) and the bean growth series (BEAN-SEED, -SPROUT, -YOUNG, -PODS, -WILTED). Consolidated
    request: `ILLUSTRATION-REQUEST.md` / `illustration-request.json` (one batch B01-GS of 10, 9 style references);
    Codex prompt and references in `teka_edu-evidence/v2-january-2027/illus-batch-v1/`. Nothing generated.
- **WAITING_FOR_ILLUSTRATIONS** (use requested AI scenes): PS 01-12, 01-14, 01-28; MS 01-15, 01-28; GS 01-13, 01-14,
  01-20, 01-22.
- **Sound needs:** `media/needs-sound-asset.tsv`, 17 rows (8 real sounds, 3 body-percussion models for guided practice,
  6 phoneme-sensitive human word models); per grade `media/sound-needs-{PS,MS,GS}.tsv`. Scored sound items use voice
  imitation only; no scored item depends on a missing recording.
- **Audio planned, not produced:** 845 Piper clip references (none synthesized).
- **Checks** (`teka_edu-evidence/v2-january-2027/checks-a/` validators, `checks-b/` the rest; every receipt exit=0):
  `month.ts january full` OK, 57 authored_valid; october / november / december full OK; `npm run typecheck` passed;
  `npm run lint` passed; `npm run test:unit` 67 files / 1573 tests passed. The first typecheck / lint / unit run in
  `checks-a/` failed (exit 2 / 1 / 127) because `tools/test-runner/node_modules` was missing in this worktree; it was
  APFS-cloned from the November worktree (identical lockfile) and the three checks rerun in `checks-b/`.

## Phase B1 (2026-12-07): corrections after AI review 1

Self-applied by the author (Claude Code); **not an independent review**. Row-by-row disposition in
`AI-REVIEW-1-DISPOSITION.md`: 51 findings → fixed 45, partly 6 (J1-7, J1-22, J1-23, J1-26, J1-39, J1-40), not 0.

- **Lessons:** 46 of 57 lesson files changed (prompts, helps, retries, intros, choice sets, nine titles, summaries); same
  mechanics count per grade (PS 56, MS 56, GS 57 activities). COVERAGE titles, two mechanics (GS 01-13, 01-22) and 11
  learning intents updated to match.
- **Validator:** January-only near-duplicate rules in `scripts/v2/month.ts` (same scored item modulo month prefix,
  layout words and shape/ribbon colour; or same answer, one choice different and a similar prompt) with a unit test.
  Their first run flagged near-repeats beyond the review; all were redesigned (listed in the disposition).
- **Open decisions recorded, not taken:** `gs0113-2` (living / not living, scored under VIV.LIFE.GS.01) needs an
  educator or owner decision; the phonology items (`ps0115-1/2`, `gs0108-3`, `gs0126-1/2`) rest on whole-word contrasts
  but stay under the French-listening gate with human recordings requested.
- **Pictures:** 368 distinct: 250 reused, 109 local cards (re-rendered to `local-art-v2/`, exit 0; GRAIN, ROCKET-WRONG
  and NEXT-TABLE cards looked at), 9 AI scenes requested (BEAN-WILTED dropped; `illus-batch-v2/`). Nothing generated.
- **Sound needs:** 17 rows, 8 updated to the new words / sounds. Audio: 845 clip references, none synthesized.
- **Checks** (`teka_edu-evidence/v2-january-2027/checks-b1-final/`, every receipt exit=0): january / december /
  november / october full OK (57 / 66 / 63 / 66 rows); typecheck passed; lint passed; unit 67 files / 1574 tests
  passed. (`checks-b1/` holds an earlier run of the same script whose typecheck / lint failed on the new test; fixed
  and rerun.)

## Phase C1 (2026-12-07): AI pictures generated as candidates

- **Generation:** the 9 requested AI pictures of batch B01-GS were generated with the Codex CLI 0.172.0 on the
  owner's ChatGPT login (`codex login status`: « Logged in using ChatGPT »; no API key, no credits). Prompt
  `illus-batch-v2/prompt-B01-GS.txt`, script `run-group.sh` (same as November), receipt `receipts.txt`:
  `group=B01-GS exit=0`. Codex made 11 images; 2 were its own retries (BEAN-YOUNG, HEN-FEED), so 9 were kept.
- **Review:** every picture was looked at against its brief: 9 accepted as candidates, 0 regenerated, 0 rejected
  (`media/generated-art-review.tsv`). This is the author session's AI check, not a human illustration review. The
  BEAN-SEED and BEAN-SPROUT subjects are small at card size because the brief fixes the same framing for all four
  stages. Human review should check this on a phone.
- **Import:** `import-generated-art.py --month january` → `teka_edu-evidence/v2-january-2027/generated-art-v1/`
  (9 WebP, 512² / 768×512). Each copy was sha256-verified against the Codex original (`verifiedAgainstOriginal`
  true for 9/9); `SHA256SUMS` was written.
- **Not done:** the request status stays `requested`, as in November, and no media root was built. The lessons that
  use these scenes (PS 01-12, 01-14, 01-28; MS 01-15, 01-28; GS 01-13, 01-14, 01-20, 01-22) now have candidates. The
  illustration and rights review (human) is still open. No Piper audio was produced.

## Points recorded for the reviewers (factual, not resolved; phase A)

- Local cards: in `POS-CHICK-IN-BASKET` the chick sits high in the basket opening; in `POS-CHICK-UNDER-CHAIR` the chick
  stands at the front legs; `SIL-BALL-SMALL` is a plain disc of about the same size as other silhouettes.
- `COLL-SEED-*` cards (red kidney beans) are no longer used: the chicks' grains are maize (`COLL-GRAIN-*`) since B1.
- PS 01-15 now uses « balle » / « bol » and « chat » / « chaussettes » / « chapeau » (B1); human recordings are requested.
- GS 01-19: the ribbons ordered there all start at the line; non-aligned starts are only in GS 01-12 and in intros.
- GS 01-14 / 01-20 use the four November portraits as choices, so Sara is a distractor in « Qui Sara appelle-t-elle ? ».
- MS 01-25: a numeral or dot card cannot be a `match_equal_sets` model (validator `group_layout_missing`); the model is
  a shell group and the numeral link is a listen_and_choose item.
- Several PS / MS / GS item sets were changed during drafting because the validator found a repeat of an earlier month
  or of another January grade; the final run has none. (Round 2 showed this held for the narrow rule only; see B2.)

## Phase B2: round-2 corrections (Claude Code, 2026-12-07; not an independent review)

- **Source:** `AI-REVIEW-2.md` (396fb6c): 0 BLOCKER, 6 MAJOR, 11 MINOR. Disposition: `AI-REVIEW-2-DISPOSITION.md`
  (fixed 14, partly 2: J2-7, J2-8; not 1: J2-10), which also corrects the four over-claimed round-1 rows (J1-12,
  J1-15, J1-17, « no hit »).
- **Validator (`scripts/v2/month.ts`):** answer-position band per grade and choice count, rank labels that sort into
  the answer order (both January only, `structuralCues`); same objective + same answer counts as a near-repeat
  (story objectives exempt); scored sorts sharing ≥ 2 item/group pairs with ≤ 2 items changed. The final rules, run
  on the B1 content, report all four targeted repeats (`gs0127-1`, `ms0126-1/2`, `ms0128-2`, `ms0129-2`) plus
  `ps0106-1`, `ps0126-2`, four label items and four position imbalances; after B2 the month passes.
- **Content:** the majors redesigned (`gs0127-1` six/huit; `ms0126-1/2` taste and touch; `ms0128-2` new words;
  `ms0129-2` heavy/light per COVERAGE); `ps0126-2` and `gs0114-1` choice sets changed after the widened rule; every
  listen_and_choose answer moved to a balanced position (no player shuffle; earlier months unchanged); cheap minors
  per the disposition. COVERAGE titles and intents, parent summaries and art requests (118; 2 ribbon cards added,
  2 dropped) updated. AI scene briefs unchanged, so no picture was regenerated.
- **Local cards:** re-rendered to `local-art-v3` (109 cards, exit 0); the new ribbon cards and the chick ON/UNDER
  chair cards were looked at.
- **Checks (`checks-b2/`, all exit 0):** validators january / december / november / october full OK; typecheck;
  lint; unit 67 files, 1576 tests.

## Phase D: round-3 corrections (Claude Code, 2026-12-07; not an independent review)

- **Source:** `AI-REVIEW-3-VERIFY.md` (c0776e2): 0 BLOCKER, 0 MAJOR, 12 MINOR. Disposition:
  `AI-REVIEW-3-DISPOSITION.md`: fixed 11 (J3-1 … J3-11), partly 1 (J3-12, recorded for the educator). The round-1
  row J1-10 is amended to « partly » with its history.
- **Validator (J3-10):** comparisons inside the month (same grade, earlier dates); two-choice items (same two pictures);
  `-ITEM` variants; rank labels from ordinal words, size scales and a final letter or number (numbers as numbers),
  one-swap order with 4+ items; answer positions for listen_and_choose, compare_quantities and match_equal_sets, with
  a rule for small counts and a 35–65 % band for two options; no answer at the same position in two choosing items in
  a row. Run on the round-3 content, the rules report J3-1, J3-9, an in-month repeat of `ms0119-2` and three in-lesson
  runs; after phase D January passes; October–December unchanged and passing.
- **Content:** J3 fixes (see the disposition) and the leftovers: `gs0107-1/2/3` and `gs0128-1/3` on new route, mark
  and row cards (routes chosen so that, drawn undirected, none repeats an October route), `ms0118-1` intro (J1-40).
  Two story intros were shortened after synthesis to keep clips under 15 s (`ps0128-1` 17.3 s → 13.5 s, `gs0114-1`
  16.0 s → 14.0 s). Sound specs updated (`ps0115-1` pain/main, `ms0119-2` bell and maracas, `gs0126-1` sifflet).
- **Local cards:** `local-art-v6/` (exit 0, 119 cards, rendered with the October courtyard plan and landmarks).
  `local-art-v4/` lacks the plan overlays and `local-art-v5/` holds two cards dropped afterwards; both are superseded.

## Phase C2: January media, local candidates (2026-12-07)

- **Audio:** Piper, same pinned voice (`fr_FR-siwis-medium` hifi92-ft, hashes checked by the script) and settings
  (PS 1.15 / MS-GS 1.10), `synth-january.py` (a copy of `synth-november.py`, output names changed only) in the offline
  container (`--network none`). `audio-ws/receipt.txt`: synth exit=0, synth-2 exit=0 (the two shortened intros).
  **845 refs, 792 distinct clips: 770 synthesized, 22 reused byte-for-byte from October / November / December
  records** (same transcript, voice and length scale). Longest clip 14.05 s; none reaches 15 s. Phase-C2a records kept
  as `audio-ws/january-audio-phaseC2a.json`. **Nobody has listened to them.**
- **Real sounds and phonemes are not synthesized:** the 17 rows of `media/needs-sound-asset.tsv` (real instruments,
  animal sounds, claps, human word models) stay `needs_sound_asset`; only the voice imitations and whole words are
  Piper clips. No transcript holds an isolated phoneme; three hold letter names (allowed: letter names, not sounds).
- **Media root `teka_edu-evidence/v2-january-2027/media-root-v1/`: 1211 assets (366 illustrations, 845 audio), 1138
  files, missing 0.** Built with `--prior-root` October v1, December r3 and November v1–v5: 0 O-3 conflicts (every
  reused earlier-month id@version has the bytes it has in those roots). Full command line in `media-root-v1.log`.
  The `--prior-root` / `--carry-root` support and the media-versions table in `fill-media.py` were ported unchanged
  from `claude/v2-phase06-candidate` (ba75b14); January has no `media-versions.json`, so every ref is version 1.
- **Inventories (`media/`):** `illustration-reuse.tsv` (233: October 79, September library 64, November 37,
  December 35, pilot 16, 05-B 2), `illustration-new.tsv` (128: 119 rendered, 9 generated), `audio-inventory.tsv`,
  `inventory-summary.json`, `audio-sound-sensitive.tsv` (45 texts: 27 onomatopoeia, 8 syllables, 7 both, 3 letter
  names). The manifest also holds 5 sprite sources used only as style references (not counted in the inventory).
- **SHA256SUMS** over the January evidence folder: `teka_edu-evidence/v2-january-2027/SHA256SUMS`.
- **Checks** (`checks-d/`, all exit 0): `month.ts` january / december / november / october full OK; typecheck; lint;
  unit 67 files, 1577 tests.

## Phase 07-B corrections Q-5..Q-7 (2026-12-08; Claude Code, not an independent review) — media root `media-root-v2`

Answers review 07-A `docs/v2-phase07a/REVIEW-07A-QA-06C-FIXES.md` Q-5, Q-6, Q-7 (branch `claude/v2-phase07b-content`).

- **Q-5 (docs only):** the ms0119-2 real-sound spec now reads « ding, tchic, tchic, ding, tchic, tchic, ding, tchic »
  (stops before the last tchic), matching the prompt, in `media/needs-sound-asset.tsv`, `media/sound-needs-MS.tsv` and
  `docs/v2-phase06/DEMANDE-ENREGISTREMENTS.md`. The generated `docs/v2-phase06/sound-registry/*` and the 06-C evidence
  files still hold the old text (not regenerated here).
- **Q-6:** ms0120-3 intro « Sur la bande des nombres, Oka avance ou recule case par case. S’il est sur la case six et
  qu’il recule d’une case, il arrive sur la case cinq. » No « Regarde : »; 6 and 5 are not choices (4, 1, 3; answer 3).
- **Q-7:** 2027-01-07/MS title « Vacances : les syllabes des mots » (lesson and `COVERAGE.tsv`); ms0107-2 intro
  « Certains noms sont courts, d’autres plus longs. Tape chaque nom dans tes mains. » The parent summary already said
  « objets et animaux ».
- **Rule O-3:** new `media/media-versions.json` puts `MED2-JAN-V-MS-0107-2-INTRO` and `MED2-JAN-V-MS-0120-3-INTRO` at
  `@2`; `fill-media.py --month january` re-run on all 57 lessons (only the two files changed).
- **Audio:** `teka_edu-evidence/v2-january-2027/audio-ws-07b/` (prep-audio from the C2 records, same pinned Piper
  voice, MS length scale 1.10, offline container): receipt synth exit=0, 845 records, **2 synthesized**, 843 reused
  byte-identical. 0107-2-INTRO@2 `da6381cc…46b1f6` 4.42 s; 0120-3-INTRO@2 `9e349e68…46d5` 9.93 s. Candidate (not
  listened, rights open).
- **Media root `media-root-v2/`: 1213 assets (366 illustrations, 847 audio), 1140 files, missing 0, carried 2, prior
  roots checked 8 (O-3 conflicts 0).** Same libraries as v1, `--prior-root` the 7 v1 roots plus January v1, and
  `--carry-root media-root-v1` (the two `@1` clips stay resolvable for editions already pinned to them). Command line in
  `media-root-v2.log`; a first attempt failed before writing (`python3 -I` hid Pillow:
  `media-root-v2.attempt1-noPIL.log`). Checksums `SHA256SUMS-07b`.
- **Inventory:** `build-inventory.py --month january` (`inventory-07b.log`): only the two `audio-inventory.tsv` rows
  change; counts unchanged.
- **Checks** (`checks-07b-r2/`, all exit 0): `month.ts` january / december / november / october full; tsc; eslint src;
  unit 73 files, 1659 tests. (`checks-07b/`: typecheck 2 and unit 127 because `tools/test-runner` was not installed in
  this worktree; installed with `npm ci --prefix tools/test-runner`, then rerun.)
- **Not done:** publish (the integrator runs `publish-december.mjs --correct` for January batches 1 and 3 with
  `media-root-v2/manifest.json`); listening; any human gate.

## Not done / next (each needs its own step)

A fresh-context verification of phases D and C2, integration on a disposable DB (another session, after merge),
review hub and browser probe; nothing is published. Human gates
(educator review, French listening, illustration and rights review, supervised child / device tests, owner acceptance)
are all open.
