# French audio: sound categories (addendum to TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md), 2026-12-06

Owner rule (2026-12-06): distinguish spoken instructions, letter names, phonemes, syllables, spoken onomatopoeia and
real environmental/animal/instrument sounds; where the objective is recognising a real sound or a phoneme, never
substitute its spoken name. Automated checks are not listening approval.

## The six categories

| Category | What the child must hear | Acceptable asset | Piper TTS? |
| --- | --- | --- | --- |
| Spoken instruction | Natural French sentences | Local Piper (pinned voice), listened to | Yes |
| Letter name | « A », « emme », « erre » as names | Piper, but every letter name must be listened to (risk: spelled as a word) | Yes, with listening |
| Phoneme | The sound itself: sustained [s:], [ʃ:], [m:] | **Human voice recording** of the isolated phoneme, inserted where « sss », « ch », « mmm » appear | **No**: TTS may read « ch » as « cé-ache » or swallow « sss » |
| Syllables | The word cut into oral syllables, one beat each (« pa / ra / pluie ») | Piper is acceptable only if each syllable is separated (comma pauses) and listened to; human recording preferred | With listening |
| Spoken onomatopoeia | A voice imitating (« boum », « miaou », « cot-cot ») where the objective is the sequence or the convention | Voice (Piper or human); human preferred for natural intonation; « tuuut » length must be heard | With listening |
| Real sound | The actual sound: drum vs bell vs whistle (grave/aigu, ART.SND), animal calls when recognition is the objective | **Recording** (licensed) or an approved local generation method; never a spoken word | **No** |

## Where they occur (automatic detection from the texts, to confirm by a listener)

`audio-sound-sensitive.tsv` lists the 83 December 2026 sensitive clips (all months, September to January: 230 in
`sound-registry/`) (category, months, id, uses, hash, text): 29 syllables,
27 onomatopoeia, 10 phonemes, 5 onomatopoeia+phoneme, 8 letter names, 3 onomatopoeia+syllables, 1 letter+phoneme.
In the review page they are priority 1 and filterable by category.

Decisions per flagged December item (from the second AI review, text only, nothing about how they sound):

| Item | Objective | Needs |
| --- | --- | --- |
| GS 12-03 (all), GS 12-15-3 « sss », « ch » | LAN.PHON.GS.01 initial sound | Human phoneme recordings [s:], [ʃ:] |
| GS 12-30-3 « mmm » | initial [m] | Human phoneme recording [m:] |
| GS 12-14-1 grave/aigu | ART.SND.GS.01 | Real instrument sounds (drum, hand bell, whistle); today the child never hears a pitch difference |
| MS/GS 12-14 « boum / ding » sequences | rhythm/sequence | Spoken onomatopoeia acceptable (listen) |
| « tchic », « tuut/tuuut » intros | framing, unscored | Spoken onomatopoeia acceptable; real maracas/whistle better |
| PS « miaou », « cot-cot », « cui-cui » | ART.SND.PS.01 convention | Spoken onomatopoeia acceptable |
| PS 12-02-3 « plus » [plys] | quantity word | Listening check: must not sound like [ply] |

Until these assets exist, the affected clips stay **candidates**; GS 12-03, 12-14, 12-15 and 12-30 are not
release-eligible for their phoneme/sound items.

## Requests (owner review; nothing commissioned or bought)

1. **Human phoneme recordings (zero cost, preferred):** one qualified francophone adult records, in a quiet room,
   each of [s:], [ʃ:], [m:] sustained 1.5 s, three takes, 48 kHz WAV. The pipeline then normalises them with the
   September chain (-19 dBFS RMS, -1.5 dBFS peak) and inserts them by hash. Rights: recorder's written consent.
2. **Instrument and animal sounds:** drum (low), small hand bell (high), whistle (high, short and long « tuuut »),
   maracas « tchic »; optional cat, hen, small bird, sheep. Source either (a) recordings made locally by the owner's
   team, or (b) CC0 recordings from a public library chosen by the owner, with the licence page archived next to each
   file. No paid service or purchase without the owner's authorization.
3. The authoring guide currently forbids sound effects in lessons; using real sounds for ART.SND objectives needs an
   explicit owner policy change (proposed: allowed only where the objective is sound recognition, ≤ 2 s, normalised,
   with a spoken prompt before and after).
