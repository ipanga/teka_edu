# November 2026 V2 package — status (phases A to F2)

## Phase F2 (2026-12-07): verification 06-C answered — current media root `media-root-v5`

`docs/v2-phase06/evidence/review-06c/VERIFY-06C-PHASE-F.md` (fresh-context AI verification of phase F: 0 BLOCKER,
1 MAJOR, 3 MINOR, 6 NOTE) is answered in `DISPOSITION.md` § Phase F2: V-1..V-7 fixed or documented, V-8/V-9 partly
(educator / illustration review), V-10 no change. Commits ba75b14, 1442247 and the STATUS commit. **Self-applied; not
re-verified; no human gate closed; nothing published or pushed.**

- **Content:** gs1113-1 intro points to the hands, positive without « au soleil » (V-9); gs1125-3 positive without
  « décrochent » (V-8). 3 clips re-synthesized (synth-6 exit=0): GS-1113-1-INTRO@3, GS-1113-1-POS@3, GS-1125-3-POS@2.
- **Media root `media-root-v5/`: 1343 assets (384 illustrations, 959 audio), 1250 files, missing 0**, carrying the 19
  v4/v3 entries no lesson requests any more (`--carry-root` v4, v3; `--prior-root` v3, v4: 0 conflicts). Full command
  line in `media-root-v5.log`. Lessons as pinned in phases E, F and F2 resolve 63/63 in v5 (`checks-f2/resolve-check.txt`);
  v1-pinned editions do not (14 historical `@1` conflicts, `checks-f2/o3-pairwise.txt`). v1–v4 kept unchanged.
- **Publish tool:** resume decided by the server's `pilotMediaIssues` over `--manifest` + `--served-manifest`;
  `--old-defects` slots checked; drafts all checked before any publication; tests unit 21, integration 6;
  targeted mutations 11/11 killed (`checks-f2/mutations.txt`). Playbook: « Switching media roots ».
- **Checks** (`checks-f2/receipt.txt`, all exit=0): `month.ts` november OK 63 authored_valid, october OK 66, december
  OK 66; unit 70 files / 1624 tests; typecheck; lint; integration `v2-publish-correction` + `v2-pilot-editorial` 19/19
  (disposable DBs). No browser probe rerun; no clip listened to.

## Phase F (2026-12-07): review 06-C fixes — media root `media-root-v4` (superseded by v5 in F2)

`docs/v2-phase06/evidence/review-06c/REVIEW-06C-NOV-DE.md` (fresh-context AI review: 0 BLOCKER, 1 MAJOR, 6 MINOR,
6 NOTE) is answered in `docs/v2-phase06/evidence/review-06c/DISPOSITION.md`: the major and all 6 minors fixed, notes
N-11/12/13 fixed, N-8 partly (the API requires `contentReviewed: true`; owner words now say no human review), N-9 and
N-10 not fixed (server change / educator decision). Branch `claude/v2-nov-06c-fixes` (77f254f, 8d18638, 1e4f2d6 and
the STATUS commit). **Self-applied; not re-reviewed; no human gate closed; nothing published or pushed.**

- **Content:** gs1113-1 asks « étendre » on WASH-CLOUDS / HANG / FOLD and no longer teaches « décrocher » (N-5, N-6;
  title « Des verbes précis : étendre, débarrasser »); ms1106-3 distractors are the ms1106-2 answer row and a new local
  ROW card (N-7); gs1125-1 intro starts « Écoute l’histoire. » (N-13, 14.28 s).
- **Rule O-3 (N-4):** `media/media-versions.json` puts 16 clips at `@2` (14 changed in phases D/E under `@1`, plus 2 new
  gs1113-1 clips); `fill-media.py` reads it; `build-october-media.py --prior-root` refuses any id@version whose bytes
  changed against an earlier root.
- **Audio:** 6 clips re-synthesized (same pinned Piper setup, offline container, `audio-ws/receipt.txt` synth-5
  exit=0): 940 refs, 885 distinct. Phase E records kept as `audio-ws/november-audio-phaseE.json`.
- **Local art** `local-art-v7/` (exit=0): 117 cards, only `ROW-CAT-HEN-GOAT-TURTLE-DOG-BIRD` new, the 116 others
  byte-identical to v6.
- **Media root `teka_edu-evidence/v2-november-2026/media-root-v4/`: 1324 assets (384 illustrations, 940 audio), 1241
  files, missing 0**, built with `--prior-root` v1, v2, v3: 0 O-3 conflicts. v1–v3 kept unchanged (verified against
  the previous SHA256SUMS). Inventories regenerated (132 new pictures: 117 rendered, 15 generated);
  `audio-sound-sensitive.tsv` 103 texts (stale ps1126-2 rows removed, N-11); `SHA256SUMS` rewritten over the folder.
- **Publish tool (N-1/N-2/N-3):** `--correct` closes resume by default; `resume_allowed` only on request with declared
  defects and all old media served; mixed batches allowed; logic in `scripts/v2/publish-correction.ts`, unit and
  integration tests. A publication from this tree uses `--manifest …/media-root-v4/manifest.json` and a server
  serving media-root-v4 (the owner preview DB `teka_test_p06b_final` still serves v3 and was not touched).
- **Checks** (`checks-f/receipt.txt`, all exit=0): `month.ts` november OK 63 authored_valid, october OK 66, december
  OK 66; unit 67 files / 1578 tests; typecheck; lint; integration `v2-publish-correction` + `v2-pilot-editorial` 18/18
  (disposable DBs). No browser probe was rerun in phase F.

**Levels reached:** drafted / technically validated / AI-reviewed twice (two fresh-context AI pedagogical review rounds,
fixes self-applied) / **not human-reviewed** / **rights open**. Media are local candidates: no picture has had a human
illustration review, no clip has been listened to, nothing is published, released or pushed.

## Phase E (2026-12-07): gs1125-1 intro shortened (17.49 s → 12.71 s); media root `media-root-v3` (1323 assets, missing 0; v2 kept; superseded by v4 in phase F). See `AI-REVIEW-3-DISPOSITION.md` § Phase E.

## Phase D (2026-12-07): verification round 3 applied — media root `media-root-v2`

`AI-REVIEW-3-VERIFY.md` (09a3b8b, fresh-context AI verification: 0 BLOCKER, 1 MAJOR, 7 MINOR; all 15 AI pictures
acceptable as candidates) is answered in `AI-REVIEW-3-DISPOSITION.md`: the major (ps1126-2 help leak) is fixed; 4 minors
fixed (R3-2, R3-3 with an existing WASH-RUN card, R3-4 text, R3-5 with the new local card NUMSTRIP6-GAP-6), R3-6 partly
(« le dernier »), R3-7 and R3-8 recorded for the human illustration review. No picture regenerated. Self-applied.

- Audio: only the 13 changed clips re-synthesized (same pinned Piper setup, offline container; `audio-ws/receipt.txt`
  synth-2 exit=0): 940 refs, 885 distinct. Phase C records kept as `audio-ws/november-audio-phaseC.json`.
- Local art `local-art-v6/` (exit=0): 116 cards, only GAP-6 new.
- **Media root `teka_edu-evidence/v2-november-2026/media-root-v2/`: 1323 assets (383 illustrations, 940 audio),
  1240 files, missing 0.** `media-root-v1/` is kept unchanged (superseded).
- Inventories regenerated (reused 246, new 131: 116 rendered, 15 generated); `SHA256SUMS` rewritten over the folder.
- Checks (`checks-d/receipt.txt`, all exit=0): validator OK 63 authored_valid; unit 65 files / 1557 tests; typecheck;
  lint.

## Phase B2 (2026-12-07): AI review round 2 applied — 670017c

`AI-REVIEW-2.md` (b890615: 1 BLOCKER, 7 MAJOR, 20 MINOR; round-1 blockers all resolved) is answered in
`AI-REVIEW-2-DISPOSITION.md`: the blocker fixed; 7/7 majors handled (M7 needed new art, now generated); round-1
partials M12/M13/M14 fixed; 15 minors fixed, 2 partly, m19 done in phase C, m15 and m20 open. A rescan of all 63
lessons per defect class found 6 more instances, fixed. Three new AI requests (BUCKET-HEAVY, BUCKET-LIGHT,
PS-BOY-SCHOOL); 2 local cards added and 2 dropped. **Self-applied: no third review has checked these fixes.**

## Phase C (2026-12-07): November media, local candidates

- **AI pictures (NOV-ILLUS-01):** 15 requested, 15 generated with the Codex CLI on the owner's ChatGPT subscription
  (`codex login status`: ChatGPT; no API key, no credits), batches B01-GS 10, B02-GS 4, B03-PS 1, receipts all
  exit=0 (`illus-batch-v3/receipts.txt`). Every picture was looked at against its brief and acceptance criteria
  (`media/generated-art-review.tsv`): **15 accepted as candidates, 0 regenerated, 0 rejected, 0 pending**, so there
  is no `PENDING-ILLUSTRATIONS.md` and no lesson is WAITING_FOR_ILLUSTRATIONS. Imported with sha256 verified against
  the Codex originals (`generated-art-v1/`). The heavy/light bucket pair reads clearly at card size; the goat
  series, the laundry series and the four portraits are consistent (same characters, courtyard and framing).
- **Local pictures:** 115 cards (`local-art-v5/`, exit=0; deterministic re-render: only the intended cards changed).
- **Audio:** Piper (same pinned voice `fr_FR-siwis-medium` hifi92-ft, hashes checked, PS 1.15 / MS-GS 1.10) in an
  offline container (`--network none`), `audio-ws/receipt.txt` synth exit=0: 940 refs, 885 distinct clips, 876
  synthesized, 9 distinct clips reused byte-for-byte from December/October records. **Nobody has listened to them.**
  `media/audio-sound-sensitive.tsv` refreshed (105 texts); `needs-sound-asset.tsv` 27 rows (gs1106-2 spec updated).
- **Media root** `teka_edu-evidence/v2-november-2026/media-root-v1/`: 1324 assets (384 illustrations, 940 audio),
  1241 files, **missing 0**. `MED2-DEC-ART-NUMERAL-7` comes from the December r3 local candidate (R2-m19).
- **Inventories** (`media/`): `illustration-reuse.tsv` (248: September library 132, October 63, December 33, pilot
  17, 05-B 3), `illustration-new.tsv` (130: 115 rendered, 15 generated), `audio-inventory.tsv`,
  `inventory-summary.json`, `generated-art-review.tsv`.
- **Shared tools:** import, prep-audio, build-media and build-inventory take `--month november`; `synth-november.py`
  added. October re-run in a scratch root with the old and the new tools: generated art, Piper workspace, media-root
  manifest and file list, the five inventory files, the illustration request and all 152 local cards are
  **byte-identical** to the committed October outputs (the October `local-art.json` additionally lists 3 cards
  October later dropped).
- **SHA256SUMS** over the November evidence folder: `teka_edu-evidence/v2-november-2026/SHA256SUMS`.
- **Checks** (`checks-c/receipt.txt`, all exit=0): `month.ts november full` OK, 63 authored_valid; `test:unit` 65 files / 1557 tests passed; typecheck passed; lint passed.

## Remaining (human / owner only)
Educator review, French listening, illustration and rights review, supervised child/device tests (including the
R2-m15 phone legibility), owner acceptance; the recorded real sounds in `needs-sound-asset.tsv`; the open minors in
both disposition registers. No publication or release.

---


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
