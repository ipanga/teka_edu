# Phase 07-C — audio work stream

Branch `claude/v2-p07c-audio` (worktree `/Users/Apple/.codex/worktrees/teka-v2-p07c-audio/teka_edu`, base `fed6462`).
Local only. Nothing published, no lesson audio regenerated or converted (the library is untouched), V2 disabled. Voice B
stays provisional, not approved. Nothing here is an approval: listening (G5b), rights (G4) and owner acceptance stay open.
Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio/` (written `<EV>` below).

## 1. Owner 07-B.1 export imported (ledger)

- Export `phase07c/owner-input/teka-ecoute-07b1-5cff2886253c34ff-2026-12-08T16-01-15-980Z.json`, sha256
  `870806daa661be6744154ff20c1f59be054f0ab1db41e4b236c7c7be9b381eaa` (read-only), page build `5cff2886253c34ff`.
- `tools/audio-prep/teka_audio/ledger_c.py` → `DECISIONS-LEDGER.md` + `decisions-ledger.json` (07-A + 07-B carried, 07-B.1
  added). Every row keyed by sampleId + sha256 and checked against the package manifest, the served file,
  SITE-SHA256SUMS and the store; pre-loaded 07-B decisions checked against the 07-B ledger: **0 mismatches**.
- 13 rows: accepted 10 (A-U12-07b1, A-U19-orig, B-NEG-07b1, B-NEG-REAL-07b1, I-PS-INTRO-07b1-alt (B), and the five DSP
  files A-U24-dsp, A-U25-dsp, G-S-DIAG-07b1, G-CH-DSP-07b1, G-M-DSP-07b1), refused 2 (A-U19-07b, I-PS-INTRO-07b1 (A)),
  « à regénérer » 1 (I-PS-POS-OQLF-07b, « Le son exact de « plus de » c'est [plys] »).
- The five DSP acceptances are recorded as **« placeholder d'évaluation locale » only**, never production.
- I-PS-INTRO: the export answers the confirmation requested in DECISIONS.md 07-C (4) per file (B accepted, A refused);
  no pause policy is generalised from it.

### Blind format test (07-B.1 section Z), decoded with the hidden key after the export

| Item | X / Y / Z | Difference | Preferred |
|---|---|---|---|
| I-PS-INTRO (narration) | MP3 64k / Opus 32k / WAV | légère | Y = Opus 32k |
| I-MS-POS (narration) | WAV / Opus 32k / MP3 64k | légère | none |
| I-GS-INTRO (narration) | WAV / Opus 32k / MP3 64k | légère | Y = Opus 32k |
| E-PAIN (minimal pair) | Opus 32k / WAV / MP3 64k | aucune | Y = WAV |
| G-S-DIAG ([s:] DSP) | Opus 32k / MP3 64k / WAV | aucune | none |
| H-CARD-CHIEN (real dog) | MP3 64k / WAV / Opus 32k | aucune | X = MP3 64k |

One listener, laptop speakers (« portable »), once. Reading: no item was heard as clearly degraded; Opus 32k was never
rejected; the WAV was not consistently preferred. Not a conclusion: a second round (sensitive categories) is in the 07-C
page, and real devices are still untested.

## 2. « plus de » [plys] regenerated (I-PS-POS-OQLF)

Rule `PLUS-DE-QUANTITY` now records the owner decision (source + note; pipeline `0.7.2-c`). Scope: affirmative quantity
« plus de » only; negation (« il n'y a plus de »), group-final silent s ([plyː]), comparatives before consonants etc. are
unchanged (regression tests `tests/test_p07c.py`). New candidate **I-PS-POS-OQLF-07c** (sha256 `e24aead717…`, plan
« … a plˈys də- banˈan … »), new bytes, no decision carried over. Sibilant frames after « ply » measured on repeated
syntheses: [plys] 40-50 ms, [ply] 0 ms. Note for the owner: I-PS-POS-07b (same sentence, [plys]) was already judged
« correct » on 2026-12-08.

## 3. Genuine animal recordings

Lesson needs (content scan + registry): chien, chat, chèvre, oiseau, poule, poussin (recognition, PS); serpent (the
lessons use the [s:] phoneme; a real hiss is optional); coq optional. 11 new Wikimedia Commons originals (chat ×3 CC0,
poule ×3 PD, poussin ×1 CC0, oiseau ×2 PD, coq PD + CC BY-SA 4.0) + the 5 from 07-B.1 → 16 candidates on the page with
licence, author, source page, attribution, untouched-original sha256 and processing. Not found free and genuine on
Commons: snake hiss, single goat bleat, CC0 dog bark → manual list (11 Freesound/Pixabay pages; Freesound needs a login,
Pixabay returns 403: not bypassed, no account created). Import: `tools/audio-prep/teka_audio/import_manual_sounds.py`.
Details: `SOURCES-AND-LICENSES-07C.md`, `<EV>/real-sounds/SEARCH-LOG-07C.md`. No agent listened to any file.

## 4. Recording list and consent template

`LISTE-ENREGISTREMENTS-ET-CONSENTEMENT.md` (French): technical requirements, phonemes and minimal pairs used by the
lessons, blank consent form. It states that nobody has consented; synthetic /s/ /ʃ/ /m/ stay local placeholders.

## 5. Delivery optimisation (TD-5 §3), sample only

See `DELIVERY-EVALUATION.md`. Provisional per-category policy (masters stay lossless WAV): narration Opus 32k WebM +
MP3 64k fallback; sensitive speech (phonemes, minimal pairs, syllables) Opus 48k WebM + MP3 96k fallback; real sounds
Opus 64k WebM + MP3 128k fallback; fallback by `canPlayType` in order WebM-Opus, Ogg-Opus, MP3. Pending the owner's
round-2 blind test and real devices.

## 6. Owner listening page 07-C

- Package `<EV>/` (build in `package-manifest.json`), site `<EV>/site/`, keys not served in `<EV>/format-eval/`.
  Builder `teka_audio/package_c.py` + `listening/samples-07c.json` + `listening/site-07c/`.
- Served now on **http://127.0.0.1:4398/** (`<EV>/start-listening-4398.sh`; it replaced only the 07-B.1 test server on
  4398). Port 4397 untouched: the coordinator switch is `<EV>/start-listening.sh` (stops the 07-B.1 server on 4397 by its
  pid file, serves 07-C, checks it; rollback = `phase07b1/audio/start-listening.sh`).
- Page: all 07-B and 07-B.1 decisions pre-loaded as « Déjà décidé » by sha256 only; I-PS-POS-OQLF-07c; section H with
  every animal candidate and its licence block + manual-download pages; section Z with the round-1 result revealed and a
  round-2 blind comparison (phoneme, minimal pair, goat: WAV vs category primary vs fallback); export
  `teka-v2-listening-07c-decisions/1`; import of 07-C, 07-B.1 and 07-B exports (applied by sha256 only).
- `activites.html`: six real activities (PS ps1202-3, ps1102-2; MS ms1202-1, ms0107-2; GS gs1202-1, gs1203-3) played in
  child order (intro, consigne, pas encore, aide, bravo) with pictures, « ▶ Tout écouter » or screen by screen; an
  owner-accepted file is reused when the text and grade are identical, otherwise a new 07-C narration (labelled); a
  switch plays the current lesson clips instead; ps1102-2 adds the real goat after the voice imitation (proposal). GS
  1203-3 narration contains DSP [s:]/[ʃ:] labelled placeholder.

## 7. Sound registry (TD-8)

`docs/v2-phase06/sound-registry/sources.json`: January root `media-root-v2` (v1 + the two 07-B @2 intros) and a
2-record provenance file `<EV>/registry-inputs/january-07b-at2-audio.json` (filtered copy of the 07-B January record,
source sha256 in `.SOURCE.txt`, so the other January clips keep their original record). Rebuilt: 4,501 files (4,499 +
ms0107-2 INTRO@2 and ms0120-3 INTRO@2), the two @1 kept and marked not in use, Q-5 (ms0119-2) spec now matches the
prompt; `--check` passes; full registry `<EV>/sound-registry-v3b/` (`sound-registry-v3/` is a superseded first build with
a wider provenance input, kept append-only). Active vs historical: lessons reference 4,387 distinct files (07-B.1
reconciliation), the registry now carries both @2 files as active and both @1 as historical.

## Checks

See `CHECKS.md` (all checks with exit codes and evidence).
