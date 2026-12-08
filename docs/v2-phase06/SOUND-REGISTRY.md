# Sound-asset registry (V2, September 2026 to January 2027), 2026-12-07

Counts and wording reconciled on 2026-12-08 with the committed build (`sound-registry/`, full registry in
`teka_edu-evidence/sound-registry-v2/`); see `docs/v2-phase07a/SOUND-RECONCILIATION.md`.

One registry for every French audio file of the V2 months, built from the existing media packages. Each distinct file
(SHA-256) appears once with every use. The registry approves nothing: release, rights and educational approval stay
"none", and the human gates (French listening, educator, supervised child tests) are only copied from the owner's
exports, for the exact bytes they were given for. Automatic checks are not listening approval.

## Files

| File | What | In Git |
| --- | --- | --- |
| `src/shared/contracts/v2/sound-registry.ts` | zod contract (`teka-v2-sound-registry/1`), categories, source kinds, gates, recordings input | yes |
| `scripts/v2/sound-registry.ts` | CLI: build / `--check` | yes |
| `scripts/v2/sound-registry/{classify,build,io}.ts` | classification + recording targets, pure assembly, read-only loaders and WAV/MP3 measurement | yes |
| `tests/unit/v2-sound-registry.test.ts` | 15 unit tests (synthetic bytes) | yes |
| `docs/v2-phase06/sound-registry/sources.json` | inputs: September catalog, month media roots, synthesis records, decision exports | yes |
| `docs/v2-phase06/sound-registry/sound-registry.tsv` | one row per file: ref, hash, bytes, duration, category, tags, source, voice, uses, flags, requests, review states, text (1.2 MB) | yes |
| `docs/v2-phase06/sound-registry/sound-ids.lock.tsv` | append-only binding SHA-256 → `soundId@version` | yes |
| `docs/v2-phase06/sound-registry/sound-registry.summary.json` | counts, inputs with digests, the 27 recording requests, and every sensitive/flagged/reviewed entry in full | yes |
| `docs/v2-phase06/sound-registry/sound-registry.schema.json` | JSON Schema generated from the zod contract | yes |
| `teka_edu-evidence/sound-registry-v2/sound-registry.json` + `SHA256SUMS` | the full registry (9.8 MB, all 4,499 entries with usages and provenance); its digest (`e306ef1f…`) is recorded in the summary. The summary's `fullRegistry.location` still reads `sound-registry-v1/` (hard-coded in `scripts/v2/sound-registry.ts`); `sound-registry-v1/` holds the superseded September–December build (3,720 entries) | no (evidence) |
| `docs/v2-phase06/DEMANDE-ENREGISTREMENTS.md` | consolidated French recording request for the owner, with the no-cost source investigation | yes |

## Build and check

```sh
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
npx tsx scripts/v2/sound-registry.ts --full-out $E/sound-registry-v2          # rebuild (re-hashes and measures every file, ~3 s)
npx tsx scripts/v2/sound-registry.ts --full-out $E/sound-registry-v2 --check  # exit 1 if any committed output differs
# January 2027 is listed in sources.json (root evidence:v2-january-2027/media-root-v1; content/v2/january is in the checkout)
```

`--month NAME=ROOT` reads `ROOT/manifest.json` (`teka-v2-pilot-media/1`), the lessons `content/v2/NAME/<date>/<grade>.json`,
`docs/v2-NAME/media/needs-sound-asset.tsv` when present, and the synthesis records stored next to the root
(`../audio-ws/out/*-audio.json`, `../sources/*-audio.json`, the layout of the October-December tools). Other options:
`--provenance FILE`, `--decisions FILE` (any of the four export formats below), `--recordings FILE`
(`teka-v2-sound-recordings/1`, for human recordings or licensed files once they exist), `--sources`, `--out`.
The build is deterministic (no timestamps; sorted output) and idempotent; the tests check both.
Unknown lesson references, needs rows that match no target or no usage, and a media reference naming two files are
reported as warnings (7 in the committed build: January needs rows that match no recording target, listed as
`REQ-UNMATCHED-…` requests).

## Design

**Identity and versions.** A *sound* is a logical utterance: `soundId = "SND-" + first 10 hex of SHA-256("speech\n" + the
NFC, space-normalised French text)`, or of the recording request it fulfils. Each distinct file of that sound is a
*version*. `soundId@version` is bound to one SHA-256 forever by `sound-ids.lock.tsv`: the builder only appends rows, keeps
rows whose file disappeared, and refuses a lock that reuses a ref. Changed bytes therefore always get a new version and
go back to review; an id is never reused. Several versions of one sound may be live at once (for example the PS pace 1.15
and MS/GS pace 1.10 renderings of the same sentence, or a September and a December rendering).

**Deduplication.** Identical bytes are one entry with all their media references (`MED2-…@n`), months and usages.
4,788 media references and 4,715 lesson usages collapse into 4,499 files; 43 files serve more than one month.

**Fields per entry** (contract `soundAsset`): ref, soundId, version, sha256, bytes, measured duration and format (WAV
header or MP3 frame walk; the manifest duration is compared, a gap over 20 ms is flagged: none), category + tags,
the review hub's automatic detection, `soundSensitive`, French text (or a description for non-speech), source kind,
pinned synthesis settings, provenance (record file, tool, note), licensing pointer, review (latest decision, five gates,
full history), media references, months, usages (`month, date, grade, lessonId, activityKey, role, objectiveId,
mediaRef, lessonDecision`), flags, recording requests, and `fulfils` for a recording.

**Source kinds.** `piper-tts` (4,440): voice `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`, model and config digests
asserted by the month tools, engine and length scale from the per-clip record, noise 0.44 / 0.32 from the tool
(`settingsFromTool`). Records come from the September batch manifests (main checkout, `docs/v2-phase04/batch-0N`), the
Phase 05-B generated manifest, `october-audio.json`, the November `november-audio.json`, phase D and phase E records, `december-audio.json` and `january-audio.json`. For the
9 December clips regenerated in run r3 the per-clip records were not archived; the registry says so and takes the voice
and the grade pace rule from `synth-december.py` (run log `v2-december-2026-r3/audio-synthesis/synth.log`).
`unconfirmed` (59): 57 September files absent from every checked synthesis receipt (the 46 legacy MP3 and 11 WAV: tutorial,
Oka, Phase 01 interface clips), matching `docs/v2-phase05/rights-and-capacity.md`, and 2 November clips
(`MED2-NOV-V-GS-1113-1-INTRO@2`, `-POS@2`) whose record exists in `v2-november-2026/audio-ws/november-audio-phaseF.json`,
a file not listed in `sources.json`. `recorded`, `licensed`: 0.
`recording-needed` is a request, not a file (see below). Licence pointer for all current files:
`docs/v2-phase05/rights-and-capacity.md`, status pending.

**Review carry-over (exact hash only).** Sources: the September consolidated catalog history, and the exports in
`sources.json`: `teka-media-validation/1` (consolidated page), `teka-v2-december-review-decisions/1` (December page; its
`audio:<sha>` decisions and `lesson:<id>:<sha16>` lesson decisions), `teka-v2-review-hub-export/1` (review hub, same
format as `review-hub.html` exports), and the owner listening receipt of 2026-12-03. Gate names map `listening`,
`educator`, `PS/MS/GS` → `listening`, `educator`, `childPS/MS/GS`; per gate the latest dated state wins. A decision is
never moved to other bytes, even for the same text. Lesson decisions are attached to a usage only when the lesson file
hash matches, and are not listening approval. Result on 2026-12-07: **1 file** has a decision and listening/educator
gates (the accepted tutorial clip `MED2-P04-TUTO-DONE-MOUSE@1`); the 22 PS December lesson acceptances appear as
`lessonDecision` on their usages. To add later exports: `--decisions FILE` or list them in `sources.json`.

**Flags.** `tts_phoneme_standin` (the synthetic voice says « sss », « ch », « mmm » where the child must hear the sound),
`tts_real_sound_standin` (an ART.SND item compares grave/aigu with a synthetic voice, or a text says « le son du
tambour » with no real sound), `needs_sound_asset` (linked from a month's needs-sound-asset.tsv by slot, activity and
role; an `ALL/<grade>` objective row links every PROMPT of that objective in the month), `listening_required`
(sound-sensitive or minimal-pair or letter speech), `transcript_mismatch`, `duration_mismatch`. Flagged stand-ins become
recording requests; they are never marked accepted by the builder.

## Categories

Primary category = first of phoneme > minimal pair > letter name > syllable > onomatopoeia > vocabulary > feedback >
instruction that applies; tags keep all of them. Rules (automatic, to be confirmed by a listener):

| Category | Rule |
| --- | --- |
| phoneme | quoted fragment « sss », « mmm », « ch », « fff »… (review-hub rule) |
| minimal_pair | linked to a phoneme-kind needs row, or a LAN.PHON/LAN.ARTIC activity whose text holds two near-identical words (oral shape ≤ 2 edits: poisson/poussin, bol/sol, les bols/les balles; rhymes such as bateau/râteau also match) |
| letter_name | « la lettre X », « le son x » (review-hub rule) |
| syllable | hyphenated or comma-cut words, « syllabe », « tape(s) » (review-hub rule) |
| onomatopoeia | « boum », « ding », « tchic », « miaou », « cui-cui »… (review-hub list) |
| vocabulary | a PROMPT « Touche/Montre le X. » in a LAN.VOC or LAN.PHON activity |
| feedback | every use is a POS or RETRY clip |
| instruction | everything else (narration, prompts, help) |
| animal_environmental, musical_object | real recordings only (none yet; all requested) |

The `soundSensitive` flag reproduces `build-review-hub.py` `audio_categories()` exactly (port tested), so it equals the
hub's priority-1 sound queue: **230 files** (97 syllables, 90 onomatopoeia, 21 letters, 10 phonemes, 5 onomatopoeia +
phoneme, 6 onomatopoeia + syllables, 1 letter + phoneme; by month 5 / 47 / 59 / 78 / 45 for Sep / Oct / Nov / Dec / Jan,
a shared file counting in each month).

## Counts (committed build, September 2026 to January 2027)

4,499 files (4,436 used by a lesson or the tutorial, 63 not used), 4,440 Piper, 59 unconfirmed, 0 recorded/licensed;
270 listening-required, 67 flagged (16 `tts_phoneme_standin`, 6 `tts_real_sound_standin`, 45 `needs_sound_asset`),
27 recording requests (18 blocking an item, 8 owner decision, 1 upgrade); 1 file with a decision.

| Category | Total | Sep | Oct | Nov | Dec | Jan |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| instruction | 2,613 | 617 | 540 | 514 | 502 | 465 |
| feedback | 1,585 | 382 | 349 | 302 | 300 | 272 |
| vocabulary | 31 | 8 | 2 | 6 | 17 | 0 |
| letter_name | 20 | 0 | 7 | 3 | 8 | 2 |
| phoneme | 16 | 0 | 0 | 0 | 16 | 0 |
| syllable | 103 | 4 | 40 | 9 | 28 | 23 |
| minimal_pair | 41 | 0 | 14 | 13 | 3 | 11 |
| onomatopoeia | 90 | 1 | 0 | 47 | 26 | 19 |
| animal_environmental | 0 | 0 | 0 | 0 | 0 | 0 |
| musical_object | 0 | 0 | 0 | 0 | 0 | 0 |
| **files per month** | **4,499** | 1,012 | 952 | 894 | 900 | 792 |

Month columns count files used in (or packaged with) that month; a shared file counts in each month.

Recording requests (detail and French spec in `DEMANDE-ENREGISTREMENTS.md`): phonemes [s:], [ʃ:], [m:], /p/ (4,
blocking); minimal pairs/model words balle-bébé-bateau, balle/pomme, je bois/je pose, un pain/un bain,
poisson/poussin, bouchon/bouton (6, blocking); instruments tam-tam, clochette, sifflet (blocking for GS 12-14-1
grave/aigu), maracas, quality pairs, body percussion (owner decision or upgrade); animals bird, goat, dog (owner
decision) and the courtyard ambience (upgrade). January adds 7 requests that match no existing target
(`REQ-UNMATCHED-…`): 5 human model-word recordings (gs0108-3, ps0115-1, ps0115-2, gs0126-2, ms0128-3), classified
`phoneme` and therefore blocking, and the real chick and cat sounds (ps0108-1, ps0108-2, owner decision); the other
January needs extend existing requests (instruments, body percussion, goat, dog; gs0126-1 is linked to REQ-PHON-S).

## How it plugs in

- **Media manifest** (`src/server/v2/pilot/media.ts`, `teka-v2-pilot-media/1`): unchanged. The registry reads the same
  manifests and keys everything by the same SHA-256 the server serves, so a registry row and a served file are the same
  bytes. A recorded sound enters a month package like any file (manifest entry `audio/wav`, named by digest) and the
  registry via `--recordings`, with `fulfils: REQ-…`; the request then shows `candidate_received`, never accepted.
- **Review hub** (`build-review-hub.py`, `review-hub.html`): same identity (one card per SHA-256), same sound-sensitive
  rule, and the hub's exports are a registry input. The registry adds what the hub does not hold: pedagogical category,
  synthesis provenance, per-file version lineage, and recording requests. Suggested next step (not done): show the
  registry category and the request id on hub cards.
- **Month tools**: `synth-*.py` reuse rules are unchanged; a January run that leaves its records in
  `audio-ws/out/january-audio.json` next to its media root is picked up automatically.

## Limits

- Categories, minimal pairs and stand-ins are detected from text; a listener must confirm them. Rhymes are tagged
  minimal_pair by the oral-shape rule.
- The 59 unconfirmed files need their exact origin before any release (the 2 November ones are resolvable by adding
  `november-audio-phaseF.json` to `sources.json`) (already an open item in rights-and-capacity.md).
- The September usages come from the Phase 05-C consolidated catalog (22 corrected editions, the 66 batch lessons and
  the tutorial), not from a September media root.
- January: built from `content/v2/january` and `v2-january-2027/media-root-v1` (listed in `sources.json`); a checkout
  without `content/v2/january` reports its usages missing (warning, tested).
- Evidence used (read-only): `phase05c-2026-12-06/owner-review`, `v2-october-2026/media-root-v1`,
  `v2-november-2026/media-root-v5`, `v2-december-2026-r3/media-root`, `v2-january-2027/media-root-v1`, the synthesis records and decision exports listed
  in `sources.json`; their digests are in the summary's `inputs`.
