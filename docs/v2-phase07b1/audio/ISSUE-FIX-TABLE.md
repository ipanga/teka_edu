# Every owner-reported audio issue (07-A and 07-B) → what the 07-B.1 package does

Package build `5cff2886253c34ff` (served on http://127.0.0.1:4398/), from commit `6381522` of `tools/audio-prep`.
« Same file » = the 07-B bytes are reused unchanged (plan sha256 identical), so the owner's 07-B decision on that exact
sha256 still applies. « New candidate » = new bytes: needs listening. Nothing here is approved; listening decides.

## 07-B export (2026-12-08, 5 « à corriger », 2 undecided, card comments)

| Item | Owner comment (verbatim) | Cause found | Fix | New sha256 | Regression test |
|---|---|---|---|---|---|
| A-U12 | « Au debut le premier 5 est prononcé "sen" au lieu de "senk". A corriger » | « Le chiffre 5 se dit » : cinq as a number name before « se » was classed « isolated » and left `sˈɛ̃k`; its [k] lasted 23-35 ms (measured, 8 runs) | `cinq` followed by a consonant without a pause → `sˈɛ̃kː` whatever its role ([k] 93-128 ms measured) | `48bc177ab59d2987…` | `test_cinq_name_before_consonant_held`, `test_cinq_k_held_duration` |
| B-NEG | « Le "s" n'est pas muet dans le son. » | **Not a rule bug**: the plan already asked for `ply`. The siwis model adds a 230-250 ms [s]-like fricative (share above 3.5 kHz > 0.6) after a group-final « ply » — learned from training speech; not after « vu », « jus », « dessus », nor after `ply` before a consonant | Silent-s « plus » at the end of a group (before a pause or punctuation) written `plyː`: 0 ms of fricative in every run (12 runs × PS/MS/GS × 5 contexts). Old file measured 230+ ms; new file ≤ 40 ms (test) | `fcb42c3ef88c3940…` | `test_negation_plus_group_final_is_long_vowel_not_plys`, `test_plus_silent_s_no_fricative`, `test_new_bneg_has_no_sibilant_tail` |
| B-NEG-REAL | « Le "s" n'est pas muet dans le son. Ensuite "phrase" est prononse "frav" au lieu de "fraz" » | Same fricative (130-190 ms before the comma of « Il ne pleut plus, »); espeak gives `fʁˈaz` correctly but in « la phrase avant » the model shrank [z] to 23-35 ms with no frication → « fra-avant » | `plyː`; word-final [z] (of the word itself, not a liaison) before a vowel → `zː` (58-81 ms with frication) | `7dd4a843b389f659…` | `test_phrase_final_z_held_before_vowel`, `test_phrase_z_audible` |
| G-S-DIAG | « Ca se prononce "sss' » | Piper cannot hold [s] (≈ 0.16 s) | Honest stand-in: a **locally synthesized** sustained [s] (shaped noise, 1.3 s, deterministic), labelled « son synthétique, pas une voix ». Also [ʃ:] (G-CH-DSP) and [m:] (G-M-DSP). The adult recording stays required (REQ-PHON-S/CH/M) | `5931c0991080ac24…` (+ `9b36005e82dc3863…` ʃ, `7dbdd8c82cc60b6c…` m) | `test_dsp_sounds_deterministic_and_shaped` |
| I-PS-INTRO | « rythme peu naturel » | « En haut » (nasal vowel + aspirated h, no liaison): the model stretched the hiatus — about 0.7 s for two syllables with a 139-151 ms gap (alignments) — twice in the text | Words joined without a space (still no liaison): gap removed (chunk 2,694 → 2,496 ms). Variant B also shortens the two explanatory colon pauses to 240 ms | `2c08dd017dfc7d07…` (A), `b7686586d3ae5d61…` (B) | `test_hiatus_nasal_join` |
| A-U19 corrected | undecided (the owner marked the **original** correct) | — | Same file kept; still to be heard | same `13d8f3d4…` | — |
| I-PS-POS-OQLF | undecided | open question [plys]/[ply] for « plus de » | Same file kept; I-PS-POS ([plys]) was marked correct | same `6473a44e…` | — |
| G-CARD-S/CH/M | « Valery » | read as an offer to be the adult speaker | **Question for the owner** (not a release): see RECORDING-REQUIREMENTS.md | — | — |
| H-CARD-SERPENT/CHEVRE/CHIEN/OISEAU | « Telecharger ici le son https://pixabay.com/sound-effects/ » | Pixabay blocks automated download (HTTP 403) | 5 real Wikimedia Commons candidates (goat 1, dog 2, bird 2) normalized; no real snake found (DSP [s:] covers the hiss); Pixabay pages listed for manual download | see SOURCES-AND-LICENSES.md | — |
| E-CARD-PAIN-BAIN | (needs_recording, no comment) | scored minimal pair | Recording requirement written | — | — |

All other 07-B samples the owner marked « correct » (35 corrected + A-U19 original) are served as **the same files**
(test `test_owner_accepted_files_reused_byte_identical`); the new rules did not change any of their plans.

## 07-A comments (blind comparison) → status now

| 07-A | Comment (short) | Fixed in 07-B (rule) | Owner 07-B verdict on the 07-B file | 07-B.1 |
|---|---|---|---|---|
| U03 | PS « un peu rapide » | PS 1.28, sentence pause 420 ms | correct | same file |
| U04 | « mangue » heard « manque » | STOP-HOLD `ɡː` | correct | same file |
| U07 | « pluss » ; pause after « Où » | PLUS-LE-DE [plys]; micro pause | correct | same file |
| U09 | pause between « pain » « main » | quote pauses | correct | same file |
| U11 | rhythm | fewer splits, MS 1.15, detached pronoun | correct | same file |
| U12 | [k] of « cinq » ; rhythm | cinq + consonant `kː` | **à corriger** (first « 5 ») | new candidate (above) |
| U13 | pause after « Écoute » ; liaison | colon pause; optional liaisons omitted | correct | same file |
| U14 | liaison, rhythm | fewer splits, quote pauses | correct | same file |
| U15 | « pluss » | PLUS-LE-DE | correct | same file |
| U16 | [k] of « cinq graines » | `kː` | correct | same file |
| U17 | « plus » → « pluss » | PLUS-QUE; six pronoun [sis] | correct | same file |
| U18 | liaison, rhythm (letter T) | micro pause after letter names | correct | same file |
| U19 | end of « debout » cut (voice C) | trim -55 dB, 90 ms tail | original marked correct; 07-B file undecided | same file, to hear |
| U20 | rhythm, liaisons too fast | detached pronoun, fewer splits | correct | same file |
| U22 | pauses after « : » / before quotes | colon + quote pauses, « parce que » grouped | correct | same file |
| U24 | « sss » read « ès-ès-ès » | recording slot (silence) | correct (preview with silence) | same file + new preview with DSP [s:] (`7531d2247f71049c…`) |
| U25 | « sss », « ch » « sèsh », « chut » without [t] | slots; `chut` → `ʃˈyt` | correct (preview with silence) | same file + new preview with DSP [s:] and [ʃ:] (`cc37881bae73933b…`) |

## Owner rule decisions of 2026-12-08 → where they live

| Decision | Pipeline |
|---|---|
| Phoneme, not letter name, in phonological activities (CH = /ʃ/, S = held /s/, « Chut ! » = /ʃyt/) | quoted « sss », « ch », « mmm » are recording slots (`config/real-sounds.json`), never letter names; `chut` lexicon `ʃˈyt`; letter names only in letter contexts (G-LETTERS) |
| Affirmative quantity comparison « le plus de » = /plys/ | PLUS-LE-DE, PLUS-QUE (tests `test_owner_quantity_comparison_keeps_plys`) |
| Do not generalize « plus » | PLUS-NEG / PLUS-FIXED / PLUS-C keep [ply] (`plyː` at group end only as an acoustic fix, still [ply]); PLUS-V [plyz]; tests cover the neighbours |
| Voice B provisional, not approved | unchanged profile status |
| Free sounds from Pixabay / other free sources | SOURCES-AND-LICENSES.md (free licence ≠ rights clearance, G4 open) |
