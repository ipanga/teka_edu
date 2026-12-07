# November 2026 V2 package — status (phase A + B1)

## Phase B1 (2026-12-07): AI review round 1 applied

`AI-REVIEW-1.md` (3de00b9, fresh-context AI review: 8 BLOCKER, 22 MAJOR, 21 MINOR) was applied in c9fab97. The
disposition is in `AI-REVIEW-1-DISPOSITION.md`.

- **Fixed:**
  - all 8 BLOCKER;
  - all 22 MAJOR (M1 only partly: « contrasting qualities » stays uncovered until recorded sounds exist);
  - 14 MINOR fully and 1 in part (m13).
- **Not fixed, with reasons:** 6 MINOR (m7, m10, m17, m18, m19, m20) and the rest of m13.
- **Self-applied.** These fixes have not been independently re-reviewed. AI review round 2 comes next.
- **Mechanics now:**

| Grade | Activities | listen_and_choose | Others |
| --- | --- | --- | --- |
| PS | 62 | 38 (61 %) | sort 8, guided 9, build 4, compare 2, order 1 |
| MS | 63 | 36 (57 %) | sort 7, guided 7, order 5, build 4, match 3, compare 1 |
| GS | 63 | 40 (63 %) | sort 6, order 5, guided 5, build 4, compare 2, match 1 |

- **Pictures:** 127 new requests in total.
  - 115 local cards, re-rendered to `teka_edu-evidence/v2-november-2026/local-art-v3/` (receipt exit=0). Compared
    with v1, 87 are byte-identical; the 18 POS cards changed (m15 scale fix); 11 are new (PAT ×6, SPLIT ×3,
    NUMSTRIP6-OKA-2, POS-BANANA-ON-TABLE); 6 are no longer used. All changed and new cards were looked at
    (`contact-sheets-v2/`).
  - 12 AI pictures (+1: GS-PORTRAIT-MAMA, a neutral family adult for `gs1130-3`) in 2 batches (B01-GS 8, B02-GS 4).
    `ILLUSTRATION-REQUEST.md` and `illustration-request.json` are regenerated; prompts are in `illus-batch-v2/`.
    Nothing was generated.
- **Sound needs:** `media/needs-sound-asset.tsv` has 27 rows (adds `gs1120-3` and an ART.SND.GS.01
  contrasting-qualities row; the `gs1120-1/2` specs are updated). `media/audio-sound-sensitive.tsv` was regenerated:
  105 texts.
- **Checks on c9fab97** (`checks-b1-final/`, every receipt exit=0): `test:unit` 65 files / 1557 tests passed;
  typecheck passed; lint passed; `month.ts november full` OK, 63 authored_valid.
- **Still open:** AI review round 2, picture generation, audio synthesis, and every human gate.

---


Branch `claude/v2-november-2026` (local, never pushed). Owner authorization 2026-12-07: local production,
integration and technical validation only. Levels used: **drafted** / **technically validated**. Nothing is AI-reviewed
yet (two fresh-context AI pedagogical review rounds come next, before any picture or audio is generated). **Nothing is
human-reviewed, listened to, rights-cleared, generated, published or released.**

## Phase A record (superseded where B1 changed it)

### Done (phase A)

- **Calendar:** verified with the 0027 rule `learningDayRefusal` on `calendar-drc-2026-2027.json`. There are 21
  eligible dates (2–6, 9–13, 16–20, 23–27 and 30 November), which gives 63 assignments, as expected. Open point: 5–6
  November are `detente-t1` (optional vacation exclusion, see `CURRICULUM-MAP.md`).
- **Plan:** `COVERAGE.tsv` (63 rows) and `CURRICULUM-MAP.md`. All November non-X objectives are assigned: PS 19, MS 20,
  GS 21. `month.ts november matrix` passes. No title is reused from September, October or December.
- **Validator:** `scripts/v2/month.ts` has the `november` config only (21 dates, batches 5/5/5/5/1; reuses December and
  October art; duplicate check against September, October and December). There is a new
  `tests/unit/v2-november.test.ts`. The October test's "unknown month" probe now uses `january`.
- **Shared tools** (`docs/v2-october/tools/*`) take `--month november`. October outputs regenerate byte-identically:
  fill-media on the 66 lessons, the merged manifest, and `ILLUSTRATION-REQUEST.md` / `illustration-request.json`.
  New November-only local kinds were added: PAT, DOTS, SPLIT, POS and SEQ.
- **Lessons:** 63 drafted, 188 activities, using only the seven existing mechanics.
  - `month.ts november full`: OK, 63 authored_valid, no issue.
  - No scored item set or title repeats September, October, December, or another November slot (validator).

| Grade | Activities | listen_and_choose | Others |
| --- | --- | --- | --- |
| PS | 62 | 42 (68 %) | guided 9, sort 4, build 4, compare 2, order 1 |
| MS | 63 | 36 (57 %) | sort 7, guided 7, order 5, build 4, match 3, compare 1 |
| GS | 63 | 37 (59 %) | sort 7, order 7, guided 5, build 4, compare 2, match 1 |

- **Pictures:** 367 distinct pictures are used.
  - 246 are reused: library 150 (P04 129, PILOT 18, P05B 3), October 65 and December 31.
  - 121 are new:
    - 110 local deterministic cards, all rendered to `teka_edu-evidence/v2-november-2026/local-art-v1/`
      (receipt `local-art-v1.exit` = 0). Every contact sheet in `contact-sheets-v1/` was looked at.
    - 11 AI scenes, requested and not generated.
- **Illustration request:** `ILLUSTRATION-REQUEST.md` and `illustration-request.json` cover 11 AI pictures in 2 batches
  (B01-GS 7: goat story + 3 portraits; B02-GS 4: laundry story). Each series is kept in one batch. The request
  includes a pedagogical-use section per picture. The Codex prompt and reference files are in the evidence folder
  `illus-batch-v1/`. Nothing was generated.
- **Sound needs:** `media/needs-sound-asset.tsv` has 25 rows:
  - 19 real sounds (animal calls; tam-tam, bell and maracas patterns; a courtyard ambience);
  - 2 body-percussion models (guided practice only);
  - 4 phoneme-sensitive word models (human voice: [b]/[p] words and minimal pairs).

  The per-grade files are `media/sound-needs-{PS,MS,GS}.tsv`. All scored sound items use voice imitation only.
  `media/audio-sound-sensitive.tsv` lists 92 TTS texts that need listening priority: 60 onomatopoeia, 11
  onomatopoeia + syllables, 12 syllables and 9 letter names. No isolated-phoneme notation (« sss », « mmm », [s]) and
  no ellipsis remain in spoken texts.
- **Checks on the final tree** (evidence `checks-final/`, every receipt exit=0): `npm run test:unit` 65 files /
  1557 tests passed; `typecheck` passed; `lint` passed; `month.ts november full` OK.
  - The first run in `checks/` had lint exit=1: an untyped `new Map()` in the new test, since fixed.

## Not done / waiting

- **WAITING_FOR_ILLUSTRATIONS:** 10 slots use requested AI art: GS 11-02, 11-16, 11-19, 11-25, 11-26 and 11-30;
  MS 11-04, 11-16, 11-25 and 11-30.
- **No audio:** about 940 Piper clip references are planned, none synthesized.
- **Not done yet:** media root, review page, browser probe.
- **Two AI review rounds** (coordinator), then picture generation and audio synthesis.
- **Human gates** (educator, French listening, rights, supervised child and device tests, owner acceptance) are all
  open.

## Known doubts for the reviewers

- **PS listen_and_choose is 68 %** (target about 60 %). Seven PS rows allow only that kind; 13, 19 and 30 could each
  swap one activity.
- **Size and style cues:**
  - Local COLL cards draw items smaller from 7 up. gs1103-3 mixed 6 and 10 and was changed to 7 vs 10; a scan found no
    other mix.
  - ROW animal size depends on row length. Choices always use equal lengths.
  - DOTS-6 uses a dice layout and 7–10 use rows of five; the intro says so.
  - MS 13-1 sorts 3D solids against flat cards, so style coincides with the sorted feature.
  - The animal portraits in PS 02 and 26 mix library sources.
- **Stories:**
  - The grandmother portrait is an adult beside two children; the brief asks for equal weight.
  - In ms1104 only the last three goat scenes are ordered (GS orders all four).
  - gs1125 recount wording is close to stating the answer.
  - PS 16 intro is long.
- **PS:**
  - The 19 title says « repas » but the order activity is a morning routine; the home tip in its summary mentions
    washing hands.
  - 20 is titled « Rouge, jaune, bleu » but sorts only red and yellow (there is no blue basket).
  - 13: SIL-MANGO is a plain oval.
  - 10 uses pelle / perle (GS vocabulary).
- **GS:**
  - 11-24 days are mapped to strip positions, so they are partly solvable by position.
  - gs1103-2 retry says the answer has two digits.
  - The new map routes HOUSE-TREE and TAP-HENHOUSE are straight lines on the October plan.
- **MS:**
  - 11 syllable convention (« o-range » = 2).
  - 12 feelings / « ask before a hug » wording needs an educator.
  - 24 « outils » group picture is a plain basket.
- **Sensitive guided practice:** PS 09 and 23, MS 12 and GS 16 (feelings, stop, boundaries) need educator and
  safeguarding review.
- **Unwritten tool rule:** a style-master sprite of a quantity alias cannot also be used as a direct picture in the same
  month (`media_definition_conflict`). It is enforced but not documented in the authoring guides.
