# Phase 08.3: the 16 `missing_asset` lessons (task 3, proposal only)

Status: **analysis and options only**. Nothing was downloaded, recorded, rewritten or published. No agent listened to
any sound. A free licence is not rights clearance: gate G4 stays open, and every file still needs owner listening (G5b/G5c).

Sources:
- r5 reconciliation `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/release/r5/run-2/b/candidate-reconciliation.json` (rule R6);
- `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/readiness/lessons-318.json` (blockers);
- sound registry `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/sound-registry-v1/sound-registry.json`;
- `tools/audio-prep/config/real-sounds.json`;
- `docs/v2-phase07b1/audio/RECORDING-REQUIREMENTS.md`;
- `docs/v2-phase07d1/audio/SOURCES-AND-LICENSES-07D1.md`;
- the lesson sources under `content/v2/`.

## 1. What is missing: 25 blocked items in 16 lessons, 8 kinds of need

The 16 lessons are 12 GS, 2 PS and 2 MS. They contain 25 blocked activity items. Every lesson has 3 activities.

| Lesson (date, grade, title) | Objective(s) | Blocked activities (kind) | Request(s) | Other blockers |
|---|---|---|---|---|
| 2026-10-12 GS « Ça commence comme « poule » » | LAN.PHON.GS.01 | gs1012-1 (sort_by_group); gs1012-3 (listen_and_choose) | REQ-PHON-P; REQ-PHON-M | |
| 2026-10-30 GS « Au revoir octobre : sons et lettres » | LAN.PHON.GS.01, LAN.LET.GS.01 | gs1030-2 (listen_and_choose) | REQ-PHON-M | |
| 2026-11-02 PS « Les voix des animaux de la cour » | ART.SND.PS.01 | ps1102-1, -2, -3 (listen_and_choose) | REQ-ANIM-OISEAU, -CHEVRE, -CHIEN | |
| 2026-11-04 GS « Ça commence comme « balle » » | LAN.PHON.GS.01 | gs1104-1 (listen_and_choose) | REQ-PAIR-B-MODELES (« balle », « bébé », « bateau ») | |
| 2026-11-11 MS « Je compte les syllabes des fruits » | LAN.PHON.MS.01, LAN.ARTIC.MS.01 | ms1111-3 (guided_practice) | REQ-PAIR-BOUCHON-BOUTON; REQ-PAIR-POISSON-POUSSIN | |
| 2026-11-13 GS « Des verbes précis : étendre, débarrasser » | LAN.VOC.GS.01, LAN.ARTIC.GS.01 | gs1113-3 (guided_practice); gs1113-1 (picture) | REQ-PAIR-BOIS-POSE; REQ-PAIR-PAIN-BAIN; G5d new picture | R4: an unresolved recording, with a candidate |
| 2026-11-27 GS « La lettre et le son » | LAN.LET.GS.01, LAN.PHON.GS.01 | gs1127-3 (sort_by_group) | REQ-PAIR-BALLE-POMME | |
| 2026-12-03 GS « Le son [s] au début du mot » | LAN.PHON.GS.01 | gs1203-1, -2, -3 (listen_and_choose) | REQ-PHON-S (×3); REQ-PHON-CH | R4: an unresolved recording, no candidate |
| 2026-12-14 GS « Écoute bien les sons » | ART.SND.GS.01, ART.SND.GS.02 | gs1214-1 (listen_and_choose) | REQ-INST-CLOCHE, -SIFFLET, -TAMTAM | |
| 2026-12-15 GS « Bonjour dans d'autres langues » | LAN.LANG.GS.01, LAN.ARTIC.GS.01 | gs1215-3 (guided_practice) | REQ-PHON-CH; REQ-PHON-S | R4: an unresolved recording, no candidate |
| 2026-12-30 GS « Revoir : les lettres M, L, S, R » | LAN.LET.GS.01, LAN.PHON.GS.01 | gs1230-3 (listen_and_choose) | REQ-PHON-M | R4: an unresolved recording, no candidate |
| 2027-01-08 GS « Vacances : des mots qui chantent » | LAN.PHON.GS.01 | gs0108-3 (sort_by_group) | REQ-UNMATCHED-80E6B6B4 (the words « seau », « scie », « râteau », « oiseau », « chapeau », « parapluie », « pluie ») | |
| 2027-01-15 PS « J'écoute le mot, je le redis » | LAN.PHON.PS.01, LAN.ARTIC.PS.01 | ps0115-1, ps0115-2 (listen_and_choose) | REQ-UNMATCHED-B65DF1B7 (« pain », « main »); REQ-UNMATCHED-C6E0559C (« chat », « chapeau », « chaussettes ») | |
| 2027-01-25 PS « Bêê, ouaf ! » | ART.SND.PS.01, ART.SND.PS.02 | ps0125-1, ps0125-2 (listen_and_choose) | REQ-ANIM-CHEVRE; REQ-ANIM-CHIEN | |
| 2027-01-26 GS « Une lettre, un son du début » | LAN.LET.GS.01, LAN.PHON.GS.01 | gs0126-1 (sort_by_group); gs0126-2 (listen_and_choose) | REQ-PHON-S; REQ-UNMATCHED-902D47C1 (« tomate », « table », « tasse », « tortue », « mangue », « chien ») | |
| 2027-01-28 MS « Poule, boule : l'histoire et ses mots » | LAN.STORY.MS.01, LAN.PHON.MS.01, LAN.ARTIC.MS.01 | ms0128-3 (guided_practice) | REQ-UNMATCHED-E2E70B87 (« poule » / « boule », « poussin » / « coussin ») | |

Kinds of need, and the number of lessons each one blocks:

1. **Sustained phonemes** [m:], [s:], [ʃ:] and a burst /p/: 8 lessons.
   - Piper holds these sounds for 0.1–0.17 s only, and espeak reads them as letter names. They need an adult voice.
2. **Whole-word minimal pairs or model words**, with a guaranteed contrast: 8 lessons.
   - These are ordinary French words. They need a human voice only because the audio standard requires a
     guaranteed contrast for scored pairs.
3. **Real animal sounds** (goat, dog, bird): 2 PS lessons.
4. **Real instrument sounds** (hand bell, whistle, djembe): 1 GS lesson.
5. **One picture** (G5d gs1113-1): 1 lesson.

## 2. Licensed free alternatives

### Animals: existing candidates (07-C, 07-D, 07-D.1)

The candidates already found and downloaded with their licence evidence are still the best available. They are listed
in `docs/v2-phase07d1/audio/SOURCES-AND-LICENSES-07D1.md` (07-D.1) and `docs/v2-phase07b1/audio/SOURCES-AND-LICENSES.md` (07-B.1).

The originals and `source.json` files are in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio/real-sounds/`. The owner has not decided on them yet (TD-36: dog and goat undecided, bird undecided).

**Dog**:

| Candidate | Licence | Author | Page | Note |
|---|---|---|---|---|
| chien-e1 | CC0 | Nicholas A. Judy | https://archive.org/details/Designers-Choice-Collection-Animals | |
| chien-e2 | CC0 | Nicholas A. Judy | same | small dog |
| chien-e3 | CC BY-SA 4.0 | Armartinell | Commons « Perro ladrando.ogg » | |
| chien-e4 | CC BY-SA 4.0 | Dr. Nono YesMaybe | Commons « Dog barking.webm » | |
| chien-1, chien-2 | CC BY-SA 3.0 | | | 07-B.1 |

chien-e5 (Rottweiler) is probably too aggressive for the specification.

**Goat**:

| Candidate | Licence | Author | Page | Note |
|---|---|---|---|---|
| chevre-e1 | CC BY-SA 3.0 | Frank Schulte, radio aporee | https://archive.org/details/aporee_11915_13992 | 3 s excerpt chosen by an energy script, not by ear; traffic in the background |
| chevre-1 | public domain | | | herd |

A single clear bleat is still missing. The best leads are the BigSoundBank CC0 pages, which need a manual download
behind a form; they are on the manual list.

**Bird**: oiseau-1 (CC0) and oiseau-2 (CC BY-SA 4.0), plus « Joseph Sardin – Passer domesticus tschilp call » (CC0).

All of these are field recordings of real animals according to their source metadata. **No synthetic or imitated
sound may be presented as an authentic animal recording.** The excluded « Snake Hiss, Simulated, Vocal » and the « Pig
… Human Imitation » files stay excluded. A TTS « bêê » or « ouaf » is a voice imitation and must be labelled as such.

### Instruments: new lookup (2026-12-10, Wikimedia Commons API, metadata only, nothing downloaded)

| Need | Candidate (Commons file page) | Licence | Author | Duration | Note |
|---|---|---|---|---|---|
| djembe, low strokes | https://commons.wikimedia.org/wiki/File:Djembe_accompaniment.ogg | CC0 | Michi Henning (own work, 2012-01-11) | 12.6 s | « bass, tone, slap »; an excerpt of one bass stroke would be needed |
| djembe | https://commons.wikimedia.org/wiki/File:Djembe_bass,_tone,_tonpalo,_slap.ogg | CC BY-SA 3.0 | Michi Henning (2012-07-03) | 4.5 s | the basic strokes in sequence |
| djembe, low | https://commons.wikimedia.org/wiki/File:Djembe_Grave.ogg | CC BY-SA 4.0 | ZappaMidiPF (2015-12-16) | 0.42 s | placeholder description (« bbbb… »): content **unclear**, do not use without listening |
| whistle | https://commons.wikimedia.org/wiki/File:218318_splicesound_referee-whistle-blow-gymnasium.wav | CC0 | SpliceSound (via freesound 218318, 2014-02-10) | 3.3 s | referee whistle in a gymnasium; the short/long pattern is unknown |
| whistle | https://commons.wikimedia.org/wiki/File:Whistle.ogg | CC BY-SA 3.0 | Ruan123 (2013-11-03) | 11.7 s | description is only « Whistle »: **unclear** whether it is a whistle instrument or a person whistling |
| bell | https://commons.wikimedia.org/wiki/File:Theaterglocke_Bezirksmuseum_Brigittenau.oga | CC BY-SA 4.0 | DrTrumpet (2025-08-05) | 5.7 s | historic theatre bell, not stated to be a hand bell |
| bell | https://commons.wikimedia.org/wiki/File:Sleigh_bells.wav | CC0 | The Midnite Wolf (2023-05-03) | 9.8 s | sleigh bells, **not** a single « ding » |

Looked at and excluded:
- « De-Handglocke.ogg »: a pronunciation of the German word, not a bell.
- The ghanta handbell (CC0): a Tibetan ritual bell « treated » for a sound-design project, so the sound may be processed.
- Church bells: wrong object.

**Finding:** no free file was found that is clearly a small hand bell with one isolated « ding ». An owner or adult
recording of a real classroom bell, whistle and djembe is the safer path. Recording real objects needs no voice
release, but it does need the owner's authorization of the source (G5c).

### Phonemes and words

No licensed file can replace a French adult voice saying the lesson's exact words with Teka's voice continuity.
The specification is in `docs/v2-phase07b1/audio/RECORDING-REQUIREMENTS.md`: WAV 48 kHz/24-bit, three takes per item,
and a written release (Teka use, no voice-model training).

Lingua Libre / Commons « Fr-… » pronunciation files exist for many single words (« Fr-clochette.ogg » appeared in
the search). They are CC BY-SA, but they have mixed voices and recording rooms, and they are words, not sustained
phonemes. They are listed here only as a fallback for the owner to judge; they are not recommended.

## 3. Equivalent activity kinds already supported (no app change)

Supported kinds, counted across `content/v2`:

| Kind | Count |
|---|---|
| listen_and_choose | 524 |
| guided_practice | 126 |
| sort_by_group | 102 |
| order_sequence | 64 |
| build_collection | 57 |
| compare_quantities | 36 |
| match_equal_sets | 24 |

| Pattern | Use for | Pedagogical change |
|---|---|---|
| **guided_practice with the adult as the model**: the parent says the words or sounds from a printed card, and the child repeats them or points | ms1111-3, gs1113-3, gs1215-3, ms0128-3 (already guided_practice: only the recorded model is removed) | small: the adult becomes the model, and the item is no longer audio-scored. These already end with « J'ai fini », so the scoring stays the same. |
| **listen_and_choose on whole TTS words with an initial-sound contrast that Piper renders clearly** (e.g. a vowel or fricative contrast already accepted elsewhere) instead of a sustained phoneme | gs1012-3, gs1030-2, gs1230-3, gs1203-1/-2/-3, gs0126-2 | **material**: the target phoneme or contrast changes (e.g. [m] → another sound), so the objective's progression changes. Needs an educator decision (G5a). |
| **sort_by_group on pictures by the written first letter** (letter recognition, LAN.LET) instead of sound | gs0126-1, gs1012-1 | **material**: moves the item from phonology to letter knowledge. |
| **listen_and_choose labelled as a voice imitation**: « Écoute la voix qui imite… » | ps1102-*, ps0125-* | **material and owner-reserved**: the owner decided on 2026-12-08 (3) that a genuine animal recording is required. The prompts of ps0125 already say « la voix ». Only the owner can revisit this. |
| **listen_and_choose on spoken descriptions of the instruments** (« le tam-tam fait boum, un son grave ») | gs1214-1 | **material**: the child would judge voice pitch words, not real instrument timbre (ART.SND.GS.01). |

## 4. Per-lesson options and calendar impact

**Calendar facts.**
- Each lesson is a fixed (date, grade) slot. A correction is a new **edition** of the same lesson key and keeps its date.
- An excluded lesson leaves its slot empty for that grade. No other lesson is moved.
- 10 of the 16 dates (2026-10-12 → 2026-12-03) are already past on 2026-12-10. For a pilot starting later, those
  lessons are only « past » lessons.
- The open dates are 2026-12-14, 2026-12-15, 2026-12-30, 2027-01-08, 2027-01-15, 2027-01-25, 2027-01-26 and 2027-01-28.

| Lesson | Option A: record (preferred) | Option B: rewrite with an existing kind | Option C: publish without the blocked item | Calendar impact |
|---|---|---|---|---|
| 10-12 GS | REQ-PHON-M + REQ-PHON-P (adult voice, one session) | B: contrast on whole words (material, educator) | no: 2 of 3 items | past date; library only |
| 10-30 GS | REQ-PHON-M (shared with 10-12, 12-30) | B (material) | possible, 2 items left (review lesson) | past date |
| 11-02 PS | owner picks goat/dog/bird among the candidates | owner-reserved (voice imitation, labelled) | no: all 3 items | past date |
| 11-04 GS | REQ-PAIR-B-MODELES (3 words) | B: TTS words if the owner accepts the [b] attack by listening | possible, 2 items | past date |
| 11-11 MS | 4 words | **adult model** (small change, recommended) | | past date |
| 11-13 GS | 4 phrases + **a new picture** (G5d) | adult model for gs1113-3; the picture still needs new art (`WAITING_FOR_ILLUSTRATIONS`) | no | past date |
| 11-27 GS | « balle » / « pomme » | B: TTS words if the contrast is accepted by listening | no: sort item | past date |
| 12-03 GS | REQ-PHON-S + REQ-PHON-CH | B (material) | no: all 3 items | past date |
| 12-14 GS | bell + whistle + djembe (recorded, or the candidates above) | B (material) | possible, 2 items | **open**: needs a decision by about 2026-12-12 to keep the date |
| 12-15 GS | REQ-PHON-S/CH (shared with 12-03) | **adult model** (small) | possible | open |
| 12-30 GS | REQ-PHON-M (shared) | B (material) | possible (review) | open |
| 01-08 GS | 7 words | B: TTS words with the rhyme accepted by listening | no: sort item | open |
| 01-15 PS | 5 words | B: TTS whole words (« pain » / « main » contrast by listening) | no | open |
| 01-25 PS | goat + dog (as 11-02) | owner-reserved | no | open |
| 01-26 GS | REQ-PHON-S + 6 words | B (material for gs0126-1) | no | open |
| 01-28 MS | 4 words | **adult model** (small) | | open |

**Shared requests.** One adult recording session covers the phoneme needs of 8 lessons
(REQ-PHON-M/S/CH/P) and the word lists of the other 8. The 07-B.1 sheet already defines it.

**Material pedagogical changes** are flagged « material » above: changing a target phoneme, moving from sound to
letter, or replacing real sounds by voice. Each needs an educator decision (G5a) and the owner's decision. The
« adult model » option keeps the objective and the « J'ai fini » scoring; it changes only who says the model.

## 5. Owner decisions requested

1. Authorize one adult recording session: who speaks, and the written release.
2. Choose among the animal candidates, or authorize a manual BigSoundBank download for the goat.
3. Choose for the instruments: record a real bell, whistle and djembe, or listen to the Commons candidates above.
4. Accept or refuse the « adult model » rewrite for 4 guided_practice items.
5. For each « material » option: an educator decision and an owner decision.
