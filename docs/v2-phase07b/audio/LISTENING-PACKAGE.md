# Phase 07-B listening package: how to review

A local French page with **60 recordings and 8 « à enregistrer » cards** (50 fiches). Nothing in it is approved;
every decision is a human listening decision for one exact file (sha256).

## Start

```sh
/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio/start-listening.sh
# open http://127.0.0.1:4397/   (bound to 127.0.0.1 only)
# stop: kill "$(cat /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio/listening-server.pid)"
```

Page build `0a0b38e2f19c54d2`, built from Git commit `8c145ed` of `tools/audio-prep` (clean tree). Files:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio/site/` (served),
`…/package-manifest.json` (every sample: sha256, plan sha256, provenance file, metrics), `…/SITE-SHA256SUMS`,
`…/store/` (append-only audio + provenance, not served).

## How to listen

1. Enter name, role, device. Listen once with headphones and once on laptop speakers; keep the volume fixed (all files
   are at -20 LUFS).
2. For every recording: « Écouter » plays from the start, the same button pauses, « Réécouter » restarts. The decision
   unlocks after one full play.
3. Choose « Correct » or « À corriger » and write what is wrong: word, sound, liaison, pause, rhythm. « Correct » is a
   listening judgment of that file only: not a pedagogical validation, not a publication approval.
4. « Plan phonétique » shows what was asked of the synthesis (phoneme string per chunk, pauses in ms, rules applied
   with their reasons). The original shows the default phonemes and 07-A settings.
5. « Exporter (JSON) » downloads `teka-ecoute-07b-<build>-<time>.json` (schema `teka-v2-listening-07b-decisions/1`:
   page build, listener, role, device, per sample `sampleId`, `role`, `sha256`, `decision`, `comment`, `plays`,
   `updatedAt`; per card a comment). Answers stay in the browser until exported; nothing is sent.
6. Give the export to Claude Code for import (same rules as 07-A: byte-identical copy + sha256, verbatim comments).

## Sections

| Section | Content | Recordings |
| --- | --- | ---: |
| A | 17 owner-reported problems: the **exact 07-A file the owner heard** (same sha256 as in the export) beside the 07-B candidate. U24 and U25 previews contain a silence where the recorded phoneme must go | 34 |
| B | « plus »: addition [plys], negation [ply], comparative [ply]/[plyz], « Il ne pleut plus », « le plus petit » | 5 |
| C | Counting 1 to 6, six/huit/dix before consonant, six/dix as pronouns, before vowels, quoted « dix » | 5 |
| D | Required liaisons (un adulte, les enfants, deux amis, trois ours) and excluded ones (tu sais utiliser, et un, les haricots) | 3 |
| E | Minimal pairs mangue/manque, pain/main/bain, poule/boule (+ card: scored pain/bain pair) | 3 |
| F | Ellipsis: the current lesson clip of « Rouge, bleu, rouge… et après ? » (re-gained only) vs 07-B | 2 |
| G | Letter names C, H; one diagnostic synthesis of a held [s] (shows the failure); cards [s:], [ʃ:], [m:] | 2 |
| H | Cards: serpent, chèvre, chien, oiseau | 0 |
| I | Complete PS / MS / GS lesson screens (PS 1202-3 intro + feedback, with « plus de » rendered [plys] and [ply] for a decision; MS 1202-1 prompt + feedback; GS 1202-1 intro) | 6 |

Phrases marked « Phrase construite » are not lesson texts; all others are the exact `transcriptFr` of the named
`mediaRef` in `content/v2`.

## Questions for the owner while listening

1. « le plus de » / « plus que » in [plys] (your request): natural in both U07 and U15?
2. « il y a plus de bananes »: [plys] (07-B proposal, avoids hearing a negation) or [ply] (OQLF)? (I-PS-POS vs
   I-PS-POS-OQLF)
3. In « « ch » fait « chut » », should the narrator say the sound [ʃ:] or the letter names « cé-hache »? (G-LETTERS)
4. Is the micro pause after « Où » and after letter names short enough?
5. MS/GS pace (1.15 / 1.10) vs PS (1.28): natural?

## Automated checks done (non-decisive)

Brave 158.0.8127.108 (Chromium engine) via Playwright, `tools/audio-prep/listening/check-site.mjs`, result
`…/phase07b-audio/checks/brave/check-results.json` (exit receipt `checks/brave-check-exit.txt`: exit 0): 50 cards and
60 audio elements match `data.js`; cards to record carry no audio; **all 60 files load metadata and decode in Web
Audio with durations equal to the WAV header (±50 ms)**; every served file hashes to the sha256 shown; decision locked
until a full play, then « Réécouter »; decision + comment persist after reload; the plan opens; the JSON export carries
the build, the listener and per-sample sha256 + decision; the store is not served (404); no console error; no off-host
request. Screenshots: `checks/brave/listening-page-brave.png`, `checks/brave/card-A-U07-brave.png`. The check reset its
own local storage. These checks prove the page works, not that anything sounds right.

## What still needs real recordings and authorized sources

| Need | Request id | Why synthesis cannot | Required authorization |
| --- | --- | --- | --- |
| [s:] held 1-1.5 s (« sss », serpent) | REQ-PHON-S | espeak reads letter names `ɛsɛsɛs`; Piper holds [s] ≈ 0.16 s | Adult French speaker, written release (use in Teka, unlimited duration, editing allowed, no model training) |
| [ʃ:] held | REQ-PHON-CH | letter names `seaʃ`; Piper ≈ 0.17 s | same |
| [m:] held | REQ-PHON-M | Piper ≈ 0.09 s | same |
| Scored minimal pairs (pain/bain …) and model words | REQ-PAIR-…, REQ-UNMATCHED-… | contrast not guaranteed; audio standard requires an adult recording when the model fails the contrast | same |
| Goat, dog, bird and other real sounds | REQ-ANIM-CHEVRE, -CHIEN, -OISEAU, REQ-INST-… | real sounds | Local recording or a source the owner approves per file (Freesound CC0 first), with archived licence page, uploader, date, sha256 (gate G5c). No paid source without owner authorization |

Nothing was downloaded, recorded or licensed in this phase. All listening gates (G5b, G5c, owner acceptance) stay open.
