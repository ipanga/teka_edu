# Phase 07-A: blind listening comparison of the narrator voice (2026-12-08)

Owner requirement: the female narrator must speak clear, natural, well-articulated French for children aged 3 to 6,
many of whom are not native French speakers. This package builds a **local blind comparison** of three versions of 25
real lesson sentences. It does **not** regenerate, replace or re-publish any of the 4,499 lesson audio files.

**No automated check and no AI judgment counts as human listening approval.** The measurements below are
non-decisive signals. The voice choice belongs to the owner, after listening by the owner and a qualified French
listener (gate G5b). Mass regeneration waits for that choice and for the rights review of the chosen voice.

## How to run the listening page

```sh
python3 -m http.server 4396 --bind 127.0.0.1 \
  --directory /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/voice-comparison-07a/site
# open http://127.0.0.1:4396/ ; stop the server with Ctrl-C when done
```

- Each card shows the exact lesson text, then « Version 1/2/3 » (order shuffled per sentence). « Écouter » plays from the
  start; the same button pauses, then « Réécouter » replays from the start. The preference can be chosen only after
  all three versions were heard to the end. « Pas de préférence » records a tie. « Pas clair » marks a version where a
  word, sound or liaison is not understood, with an optional comment.
- Answers stay in the browser (localStorage key `teka-voice-07a:8bac0b091c03646f`) until « Exporter (JSON) » or
  « Exporter (CSV) » downloads them. No network access; nothing is sent.
- Listen once with headphones and once on laptop speakers (audio standard, Delivery row). Do not change the volume
  inside a sentence: the three versions are loudness-matched.
- Unblinding: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/voice-comparison-07a/key/reveal-key.json`
  (sha256 `5c5c94302a9209c86d1e38a47aca498ef1615446c27ac566651d7313f6de5641`) maps every `sampleId` to A, B or C.
  It is outside the page directory, is not loaded by the page and is not served (checked: HTTP 404). Do not open it
  before the export. The exported JSON carries `sampleId` and the sample SHA-256, so it can be joined to the key.
- Known limit of the blinding: the versions differ in length (B and C are slower), so a listener can notice pace. That
  is the property being judged, not a leak of the variant name.

## Part 1: audit of the current lesson voice configuration

| Item | Current value (variant A) | Source |
| --- | --- | --- |
| Engine | Piper `piper-tts` 1.5.0 (GPL-3.0-or-later), onnxruntime 1.32.0, numpy 2.5.5, run offline in `python:3.12-slim` (`--network none`) | `evidence:v2-january-2027/audio-ws/py`, `synth-*.py` |
| Voice id | `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb` (rhasspy/piper-voices commit `cf910fb59f1d79ab3b625a63993a108751c6c25d`; siwis fine-tuned from hifi_tts_92) | `docs/v2-october/tools/synth-*.py`, RIGHTS-EVIDENCE.md §2 |
| Model sha256 | `voice.onnx` `b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef`; `voice.onnx.json` `df814aa3dfedd00510a07144442cc0a220ff21e43d03c3b078444fc0be68fc37` (asserted by every month tool) | same |
| length_scale | PS 1.15, MS and GS 1.10 (per clip record `lengthScale`; registry: 1,437 clips at 1.15, 3,003 at 1.10, 59 unknown) | synth tools; registry TSV |
| noise_scale / noise_w | 0.44 / 0.32 (model defaults 0.5 / 0.333). Taken from the tool, not stored per clip (registry `settingsFromTool`) | synth tools |
| Sentence handling | Piper phonemizes per sentence (`. ! ?`); each sentence synthesized alone; 120 ms lead silence, trim at −48 dBFS with 23/43 ms margins, 10 ms fades, **240 ms between sentences**, 210 ms tail. Commas and colons get only the model's own short pause | same |
| Text normalization | **None.** The transcript is phonemized as displayed by espeak-ng (bundled in the wheel). Digits are read by espeak (only 6 transcripts contain digits, all January MS/GS « 3 », « 4 », « 5 ») | same |
| Pronunciation overrides | **None in the month tools** (`phonemes` = `defaultPhonemes` in every record). The Phase 01 owner corrections (`ui.tuto.3`, `fb.retry.1`, `gs01.q1/q4`, `lib.gs01`) were handled separately (Phase 01-R2) | records; audio standard |
| Loudness | Gain to −19 dBFS RMS with sample peak capped at −1.5 dBFS; 16-bit mono WAV, 22,050 Hz. No LUFS normalization | synth tools |
| Measured (60 random registry Piper clips, seed 720261208, + 5 « unconfirmed » + the 25 A clips; BS.1770-4) | integrated loudness −20.2 to −17.7 LUFS over the 90 clips (random 60: −20.1 to −17.9, median −18.8); RMS −19.0 dBFS; sample peak ≤ −1.5 dBFS; estimated true peak ≤ −1.33 dBTP; 0 clipped samples; lead silence median 143 ms, tail median 248 ms; all 22,050 Hz mono | `evidence:voice-comparison-07a/ws/audit.json` |
| Player | One shared `HTMLAudioElement` per player, created lazily on the first play, `preload="auto"` (set when created, so no clip is preloaded before the first play); one clip at a time, each play cancels the previous; « Réécouter » replays the current phase's clip from the start; intro/prompt/feedback play automatically on stage change unless muted or paused; a refused autoplay shows « blocked » (no exception); mute stops the clip | `src/components/v2/pilot/audio.ts`, `PilotPlayer.tsx` |

Loudness spread: the RMS rule leaves a spread of about 2.5 LU in measured loudness between clips (−20.2 to −17.7 LUFS). That
is small but audible between consecutive clips; a LUFS target would remove it. This is a signal, not a decision.

**Pronunciation signals from the default phonemes (espeak-ng, used by A, B and C alike; non-decisive, to be checked
by the listener):**

- U24/U25: « sss » is phonemized `ɛsɛsɛs` (letter names « S S S ») and « ch » `seaʃ` (letter names « C H »). The
  synthesized clips therefore do not say the sounds [s:] and [ʃ:] at all. This confirms the existing flag
  `tts_phoneme_standin` and the blocking requests REQ-PHON-S and REQ-PHON-CH; no voice setting fixes it.
- U17: « plus que six et que huit » gives `sˈiz e` (liaison [z] after « six » before « et »); careful speech expects
  [sis e]. Listener to confirm.
- U13: « les mots en morceaux en tapant » gives optional liaisons `mˈoz ɑ̃`, `mɔʁsˈoz ɑ̃`. Acceptable in careful
  speech; listener to judge naturalness.
- U07/U15: « le plus de » gives [ply] (no [s]), the form the owner questioned in Phase 01 (`gs01.q1/q4`).
- U06: « Essaie encore » gives `esˈɛ ɑ̃kˈɔʁ` (no intrusive [t]); U21 `œ̃n adˈylt`, `le-z ɑ̃fˈɑ̃` (required
  liaisons present); U12/U16 « cinq objets » `sˈɛ̃k ɔbʒˈɛ`, « cinq graines » `sˈɛ̃k ɡʁˈɛn` (final [k] kept).
- U14: the written split « Pous, sin » is phonemized `pˈu, sˈɛ̃`, i.e. the oral syllables [pu.sɛ̃]. The display text
  and the sound differ; pedagogical reviewer to decide whether the written split should be « Pou, ssin ».

## Part 2: the 25 utterances

Exact transcripts as in `content/v2/**` (resolved by `prepare.py` from `mediaId@version`, checked against the
registry text). Selection file: `docs/v2-phase07a/tools/utterances.json` (with the reason for each item). PS 9, MS 5,
GS 11; September 9, October 5, November 1, December 6, January 4. Durations A / B / C in seconds (before matching).

| Id | Grade | Lesson | Media ref | Registry category | Text | A sha256 (lesson bytes) | A / B / C s |
| --- | --- | --- | --- | --- | --- | --- | --- |
| U01 | PS | LSN2-PS-9002 | `MED2-P04-VOICE-PS-0901-A1-PROMPT@1` | vocabulary | Touche la tasse. | `1a35449061a4` | 1.42 / 1.47 / 1.47 |
| U02 | PS | LSN2-PS-1003 | `MED2-OCT-V-PS-1005-1-PROMPT@1` | instruction | Touche le nez. | `e05a5decaab4` | 1.06 / 1.10 / 1.42 |
| U03 | PS | LSN2-PS-9003 | `MED2-P04-VOICE-PS-0902-A1-INTRO@1` | instruction | Regarde comment je fais. Voici un tabouret. Je lui donne une balle, une seule. Le tabouret a sa balle. | `69f7e4f908d5` | 7.22 / 8.15 / 8.67 |
| U04 | PS | LSN2-PS-1216 | `MED2-DEC-V-PS-1222-2-INTRO@1` | instruction | Les mangues sont propres. Malia a une idée pour sa famille. Écoute bien. | `175a3abbd511` | 4.74 / 5.41 / 5.79 |
| U05 | PS | LSN2-PS-1018 | `MED2-OCT-V-PS-1026-3-RETRY@1` | feedback | Vous pouvez recommencer ensemble, tranquillement. | `76a9ccbf9625` | 3.32 / 3.41 / 3.60 |
| U06 | PS | LSN2-PS-9028 | `MED2-P04-VOICE-PS-0930-A2-RETRY@1` | feedback | Essaie encore. Montre chaque fleur, une seule fois. | `bd7b84be8e1d` | 4.02 / 4.41 / 4.28 |
| U07 | PS | LSN2-PS-9017 | `MED2-P04-VOICE-PS-0915-A2-PROMPT@1` | instruction | Où y a-t-il le plus de bananes ? | `0a7577e8c490` | 1.81 / 1.91 / 2.27 |
| U08 | PS | LSN2-PS-1101 | `MED2-NOV-V-PS-1102-1-PROMPT@1` | onomatopoeia | Écoute : « cui-cui, cui-cui ». Qui fait « cui-cui » ? | `60c7632017d3` | 3.31 / 4.13 / 4.21 |
| U09 | PS | LSN2-PS-0109 | `MED2-JAN-V-PS-0115-1-HELP@1` | minimal_pair | Écoute les deux mots : « pain », « main ». Ils ne sonnent pas pareil. | `093b617d4302` | 4.19 / 4.46 / 4.51 |
| U10 | MS | LSN2-MS-9003 | `MED2-P04-V-MS-0902-3-POS@1` | feedback | Bravo, tu as trouvé le groupe de deux mangues. | `0744ae0763ea` | 3.15 / 3.17 / 2.93 |
| U11 | MS | LSN2-MS-0106 | `MED2-JAN-V-MS-0112-1-PROMPT@1` | instruction | Compte chaque carte. Range-la sous le bon chiffre : trois ou cinq. | `5f8afd4b7dd5` | 4.76 / 4.78 / 4.69 |
| U12 | MS | LSN2-MS-0115 | `MED2-JAN-V-MS-0125-2-INTRO@1` | instruction | Le chiffre 5 se dit « cinq ». Pour trouver cinq objets, on compte en touchant chaque objet une seule fois. | `59c220afedd0` | 5.87 / 6.28 / 6.61 |
| U13 | MS | LSN2-MS-1203 | `MED2-DEC-V-MS-1203-1-INTRO@1` | syllable | Oka coupe les mots en morceaux en tapant dans ses mains. Écoute : pa, ra, pluie. Trois tapes : le mot parapluie a trois syllabes. | `566b4bf0ad91` | 8.20 / 9.20 / 10.20 |
| U14 | MS | LSN2-MS-0103 | `MED2-JAN-V-MS-0107-1-INTRO@1` | instruction | On peut taper les morceaux d’un mot dans les mains. Écoute : « loup », un clap. « Pous, sin », deux claps. | `d2d7dae14a19` | 6.85 / 7.39 / 6.82 |
| U15 | GS | LSN2-GS-9016 | `MED2-P04-VOICE-GS-0914-A1-PROMPT@1` | instruction | Touche le groupe où il y a le plus de cailloux. | `95058aa6edab` | 2.24 / 2.27 / 3.19 |
| U16 | GS | LSN2-GS-9013 | `MED2-P04-VOICE-GS-0909-A3-PROMPT@1` | instruction | Mets cinq graines dans le premier bol et quatre dans le deuxième. | `e04f740f5023` | 3.72 / 3.88 / 3.73 |
| U17 | GS | LSN2-GS-9028 | `MED2-P04-VOICE-GS-0930-A1-POS@1` | feedback | Oui : dix fanions. C’est plus que six et que huit. | `04220c2ada81` | 3.88 / 4.04 / 3.94 |
| U18 | GS | LSN2-GS-1004 | `MED2-OCT-V-GS-1006-2-PROMPT@1` | letter_name | Touche la lettre T en capitale. | `e39f1ca6b334` | 2.05 / 2.15 / 2.24 |
| U19 | GS | LSN2-GS-1004 | `MED2-OCT-V-GS-1006-1-HELP@1` | instruction | Le I en capitale est la lettre la plus simple : un seul trait, tout droit, debout. | `76868ac37dd1` | 5.13 / 5.64 / 5.39 |
| U20 | GS | LSN2-GS-1016 | `MED2-OCT-V-GS-1022-1-PROMPT@1` | instruction | Écoute les morceaux : « pa », « nier ». Recolle-les. Quel mot entends-tu ? | `0f9c708e0a31` | 4.63 / 4.97 / 5.34 |
| U21 | GS | LSN2-GS-9025 | `MED2-P04-VOICE-GS-0925-A1-PROMPT@1` | instruction | Avec un adulte, regarde les enfants. Quel jeu choisirais-tu, et pourquoi ? | `ce81e7d65fc2` | 5.03 / 5.23 / 5.39 |
| U22 | GS | LSN2-GS-1205 | `MED2-DEC-V-GS-1207-3-INTRO@1` | instruction | Le petit mot « parce que » dit pourquoi. Écoute : « Le garçon se tient le ventre parce qu’il a faim. » | `b5ae1f63cee6` | 5.31 / 5.28 / 6.25 |
| U23 | GS | LSN2-GS-1201 | `MED2-DEC-V-GS-1201-1-INTRO@1` | instruction | C’est la saison des pluies. Regarde : l’enfant tient son parapluie ouvert. « Tenir », « ouvrir » : chaque verbe dit un geste précis. Aujourd’hui, une fille va chercher de l’eau pour le jardin. | `7fa625bc153e` | 11.61 / 11.63 / 12.98 |
| U24 | GS | LSN2-GS-1203 | `MED2-DEC-V-GS-1203-1-PROMPT@1` | phoneme | Quel nom commence par le son « sss », comme « sac » ? | `0133b4626dd2` | 3.02 / 3.03 / 3.87 |
| U25 | GS | LSN2-GS-1203 | `MED2-DEC-V-GS-1203-3-INTRO@1` | phoneme | Attention, certains sons se ressemblent. « sss » siffle comme un serpent. « ch » fait « chut », comme quand on demande le silence. Écoute bien la différence. | `0e10af4dd370` | 8.87 / 9.32 / 11.26 |

Full lesson hashes, usages and per-sample phonemes: `evidence:voice-comparison-07a/ws/utterances.resolved.json` and
`ws/variants.json` (sha256 `23d6330c14a2734e45bc10e1499d7b893fae56febeb2709731851aec7d7f6d05`). U24 and U25 belong to
blocked items (REQ-PHON-S, REQ-PHON-CH): they are here only to compare voices; whatever is chosen, those items stay
blocked until an adult recording exists.

## Part 3: the variants

| | A (current) | B (same voice, articulation) | C (alternative female voice) |
| --- | --- | --- | --- |
| Bytes | the lesson WAV itself (exact registry bytes, copied and hash-checked), then only re-gained | new synthesis | new synthesis |
| Voice | siwis `cf910fb` (hashes above) | same model and config | `fr_FR-upmc-medium`, speaker « jessica » (id 0) |
| length_scale | PS 1.15 · MS 1.10 · GS 1.10 | **PS 1.28 · MS 1.20 · GS 1.14** | same as B |
| noise_scale / noise_w | 0.44 / 0.32 | **0.40 / 0.28** (steadier phoneme durations and timbre) | same as B (model defaults would be 0.5 / 0.333) |
| Sentence gap | 240 ms | **PS 420 · MS 360 · GS 320 ms** | same as B |
| Comma / colon / semicolon | model pause only | **sentence split after `, : ;` (punctuation kept, continuation prosody) + PS 200 · MS 160 · GS 140 ms** | same as B |
| Text normalization | none | **digits 0–20 written as French words** in the synthesis text (U12 « 5 » → « cinq »); displayed text unchanged; no syllable separation forced, no silent letter pronounced | same as B |
| Pronunciation overrides | none | none (on purpose: the comparison isolates voice and pacing) | none |
| Chain | 120 ms lead, trim −48 dBFS (23/43 ms), 10 ms fades, 210 ms tail, −19 dBFS RMS / −1.5 dBFS peak | same chain | same chain |

**Loudness matching (all three, per sentence).** ITU-R BS.1770-4 integrated loudness (K-weighting re-derived for
22,050 Hz, 400 ms blocks, 75 % overlap, −70 LUFS absolute and −10 LU relative gates), one gain per version to
**−20 LUFS**; true peak (4× FFT oversampling estimate) must stay ≤ −1.5 dBTP, otherwise the whole sentence group is
lowered together (5 sentences: U08 −20.38, U13 −20.22, U14 −21.06, U17 −21.06, U21 −20.03 LUFS). Result: the three
versions of every sentence measure the same integrated loudness (difference 0.00 LU after 16-bit rounding); 0 clipped samples. Gain only; no compression or EQ.

**B choices, stated plainly.** Pace is the main lever for non-native 3–6-year-olds: PS gets the slowest pace and the
longest pauses, GS stays close to natural speech (audio standard: « slower clear PS prompts, short connected sequences
for MS and natural purposeful phrasing for GS »). Splitting at commas lengthens list pauses (« pa, ra, pluie »,
« pain », « main ») but may sound segmented on ordinary clauses; the listener decides. B-PS / B-GS are the grade rows
of B; no separate page versions were added, to keep the listening load at 75 samples.

**Voice C: research and rights.** Piper French voices (Hugging Face `rhasspy/piper-voices/fr/fr_FR`, read
2026-12-08): gilles (low), mls (medium, 125 speakers, from scratch, MLS / OpenSLR 94, « CC-BY 4.0 »), mls_1840 (low),
siwis (current), tom (male), upmc (medium, 2 speakers: jessica female, pierre male). upmc was chosen because it is
the only other medium-quality single-female-speaker French voice with the same hifi_tts_92 fine-tune lineage as the
current voice; mls is a 125-reader multi-speaker model trained from scratch (lower expected quality, speaker choice
would itself need a listening round).

| Item | upmc « jessica » (C) |
| --- | --- |
| Files | `https://huggingface.co/rhasspy/piper-voices/resolve/7e394cbe8861b97c4b4bccbae60f2ce57dcd916f/fr/fr_FR/upmc/medium/` `fr_FR-upmc-medium.onnx`, `.onnx.json`, `MODEL_CARD`; downloaded 2026-12-08 (UTC) to `evidence:voice-comparison-07a/models/upmc-medium/` (`downloaded-at.txt`, `SHA256SUMS`) |
| sha256 | `.onnx` `5fb1f33170653efe62f5d209d7c89743c5402e24e6010cb0b66cd39ec836e315` (equals the Hugging Face LFS oid) · `.onnx.json` `ee6df9a4ee72b042c0f8dc666bf3045c8a0c126c71b7bc5e45d2c61bcbdf8954` · `MODEL_CARD` `a2bfe31ce1df02777c4e9e7c29f2cb212ad23f6f7cfd582e39e5b486c499b055` |
| Model card | « Dataset … URL: https://github.com/marytts/upmc-jessica-data … License: http://creativecommons.org/licenses/by-sa/4.0/ »; « Finetuned from the U.S. English hifi_tts_92 base model (… the voice of Cori Samuel, Hi-Fi TTS reader 92) »; `piper_version` 1.5.0 |
| Dataset | marytts/upmc-jessica-data README: « This work is licensed under a Creative Commons Attribution-ShareAlike 4.0 International License »; « recorded in 2013 at the Institut des Systèmes Intelligents et de Robotique (ISIR) … by Jessica Durand, a female native speaker of French » |
| Maintainer | piper1-gpl `docs/COMMERCIAL_USE.md`: « The Piper project grants no license over voice models. » « Whether a trained model is a derivative work of its recordings is unsettled. » Row: `fr_FR-upmc-medium` · CC BY-SA 4.0 · 2 speakers (hifi_tts_92 group, so the Hi-Fi TTS attribution chain applies too) |
| Evaluation use | Permitted: CC BY-SA 4.0 allows copying and adapting for any purpose; local evaluation creates no distribution |
| Production | **Licence NOT confirmed adequate for production.** Open questions for the rights reviewer: whether ShareAlike reaches the model and its generated audio (and therefore the lesson clips or app); attribution wording for two chains (UPMC/ISIR + Jessica Durand, Hi-Fi TTS / Cori Samuel); the named speaker's personality/voice rights for a children's app in the DRC and other markets. Not resolved here; no licence was accepted or committed to |

The siwis questions already open in `docs/v2-phase06/RIGHTS-EVIDENCE.md` §2 (checkpoint grant, derivative status,
performer/voice-likeness rights) stay open and are not resolved here. A consenting adult French speaker with a
written release remains the fallback for any voice, and the requirement for phonemes and minimal pairs.

## Part 4: automated checks (non-decisive)

`docs/v2-phase07a/tools/check-site.mjs`, Playwright from the main checkout, browsers from
`$(cat /private/tmp/teka-v2-phase03-active)/browsers`, page served by `python3 -m http.server 4396`:

| Check | Chromium | WebKit |
| --- | --- | --- |
| 25 cards, 75 `<audio>` elements | pass | pass |
| every audio element loads metadata and its bytes decode in Web Audio; duration equals the WAV header (±50 ms) | pass 75/75 | pass 75/75 |
| preference disabled until the three versions were heard; play each to the end; pause; replay to the end, counted | pass | pass |
| preference, « Pas clair », comment and listener name persist after reload | pass | pass |
| JSON and CSV exports download and contain the choice (25 items; header + 75 rows) | pass | pass |
| page and `data.js` contain no variant name, voice name or seed; `../key/reveal-key.json` not served (404) | pass | pass |
| no console error, no off-host request | pass | pass (after allowing inline styles for WebKit's own media-control stylesheet in the CSP) |

Firefox was not covered: Playwright's Firefox did not launch on this machine (« Could not find profile folder »).
Results and the test exports (listener « Contrôle automatique », not a listening decision) are in
`evidence:voice-comparison-07a/checks/{chromium,webkit}/`; screenshot `checks/page-chromium.png`. The test reset its
own localStorage. No server was left running.

Other non-decisive signals per sample (`ws/variants.json`): duration, speech-active time (20 ms frames above −40 dBFS),
integrated loudness, sample and true peak, clipped samples, lead/tail silence, phonemes per clause.

## Provenance and reproduction

All tools are in `docs/v2-phase07a/tools/`; bulky outputs in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/voice-comparison-07a/` (not in Git).

1. `python3 -I docs/v2-phase07a/tools/prepare.py --ws $V/ws --evidence $E`: resolves texts and copies the A lesson
   bytes (hash-checked) and the 65 audit clips.
2. `$V/run-synth.sh` (nohup; receipt `synth-exit.txt`: `exit=0 at=2026-12-08T08:13:51Z`): runs `synth-compare.py`
   in `python:3.12-slim` (`python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016`, pulled
   2026-12-08 because the earlier local copy was gone; free public image), `--network none`, the pinned Piper
   environment mounted read-only from `evidence:v2-january-2027/audio-ws/py`, siwis from
   `evidence:v2-december-2026/audio-synthesis`, upmc from `models/upmc-medium`. B and C are not byte-reproducible
   (Piper's noise is unseeded); the bytes used are the ones hashed in `variants.json` and `key/SITE-SHA256SUMS`.
3. `python3 -I docs/v2-phase07a/tools/build-site.py --ws $V/ws --site $V/site --key $V/key` (seed `7020261208`,
   page build `8bac0b091c03646f`, `data.js` sha256 `e7352680ff977a7deae380f3a57bf176ac1063602e8019dd0483b97fa0a02e76`).
4. Serve and run `check-site.mjs` (Part 4), then stop the server.

## Decision path (owner)

1. Owner and a qualified French listener each complete the page and export JSON + CSV (both devices).
2. Unblind with `reveal-key.json`; tabulate preferences and « pas clair » per variant and per grade.
3. Owner chooses: keep A, adopt B settings (same voice, no new rights question), or C (only after a rights review of
   CC BY-SA 4.0 and the speaker's rights), or an adult recording.
4. Only then: regenerate the affected clips with new versions in the sound registry (new bytes = new listening), never
   by overwriting. Blocked phoneme, minimal-pair and real-sound items stay blocked regardless of the voice choice.
