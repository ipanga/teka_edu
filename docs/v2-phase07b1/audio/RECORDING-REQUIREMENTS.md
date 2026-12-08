# Recordings still required (Phase 07-B.1)

Items that Piper or local DSP cannot render faithfully. A DSP stand-in (G-S-DIAG, G-CH-DSP, G-M-DSP) is a listening aid,
**not** a substitute: it stays « not releasable » until the owner decides otherwise (G5b).

## Common technical specification (every voice item)

- Master: **WAV, 48 kHz, 24-bit, mono**, no processing on the master (no noise reduction, no compression, no EQ);
  peaks between -12 and -6 dBFS; 0.5 s of room tone before and after each take; 3 takes per item, file name
  `<REQ-ID>_take<n>.wav`.
- Room: quiet furnished room (sofa, curtains, carpet), door and windows closed, no fan/AC/fridge, no echo; background
  below about -60 dBFS. Microphone 15-20 cm from the mouth, slightly off-axis (avoid breath on [s]/[ʃ]); any decent
  USB or phone microphone in a quiet room is acceptable for a first pass; same set-up for all items.
- Speaker: one adult native French speaker, standard French pronunciation (as Teka's narration), calm warm voice.
  The owner wrote « Valery » on the three phoneme cards: **to confirm** whether the owner will be that speaker (and
  for which items). Nothing is recorded or released until confirmed.
- **Written release (required before use)**: speaker's name, items, permission to use in Teka Edu (app and lessons),
  unlimited duration, editing allowed (trim, level), no use for training a voice model, no sale of the recordings as
  such, date and signature. An adult speaker only; no child voice.
- Delivery: send the takes as they are; the pipeline makes the delivery files (trim, -20 LUFS for voice, true peak
  ≤ -1.5 dBTP), keeps the masters append-only and records the sha256. Each file then needs listening (G5b).

## Items

| Request | Text / phoneme | Duration | Direction | Why synthesis cannot |
|---|---|---|---|---|
| REQ-PHON-S | [s:] — the snake sound, « sssss » | 1.2-1.5 s, steady | no vowel before or after (never « ès »), even loudness, end without a [t] | Piper holds [s] ≈ 0.16 s; espeak reads « sss » as letter names |
| REQ-PHON-CH | [ʃ:] — « chhhh » as in « chut » without « ut » | 1.2-1.5 s | lips rounded, no vowel | Piper ≈ 0.17 s; espeak reads « ch » as « cé-ache » |
| REQ-PHON-M | [m:] — « mmmm », mouth closed | 1.2-1.5 s | steady pitch, no « eu » at the end | Piper ≈ 0.09 s; DSP [m] is the least natural |
| REQ-PAIR-PAIN-BAIN | « pain » … « bain » (each word alone) | 2 words, 400 ms apart; plus each word alone | clear [p] (no voicing) vs [b] (voiced) | scored minimal pairs need a guaranteed contrast (audio standard) |
| REQ-PHON-S-WORDS (optional) | « sac », « seau », « scie », « sable », « sandales » with a slightly longer initial [s] | word each | for the GS 1203 phoneme lessons | the initial [s] carries the lesson |

## Real sounds (not voice)

| Request | Need | Current state |
|---|---|---|
| REQ-ANIM-SERPENT | snake hiss 1-2 s, or use REQ-PHON-S (a voice « sss » is the pedagogical model anyway) | no free real recording found on Wikimedia Commons; Pixabay pages for manual download listed in SOURCES-AND-LICENSES.md |
| REQ-ANIM-CHEVRE | one goat bleat 1.5-2.5 s | candidate chevre-1 (public domain, herd — first 4 s only; a single bleat from Pixabay would be better) |
| REQ-ANIM-CHIEN | two friendly barks 1.5-2.5 s | candidates chien-1, chien-2 (CC BY-SA 3.0) |
| REQ-ANIM-OISEAU | short chirps 2-3 s | candidates oiseau-1 (CC0), oiseau-2 (CC BY-SA 4.0, first 4 s of an 80 s recording) |

For every real sound the owner confirms per file (licence, attribution, suitability for 3-6 year olds); a free licence
is not rights clearance (gate G4 stays open).
