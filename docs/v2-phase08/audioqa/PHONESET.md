# Phone set: phoneme model <-> IPA (one table)

Generated from `tools/audio-qa/teka_audio_qa/phoneset.py` (the code is the source of truth). Model
`imenba6/wavlm-large-fr-phoneme-recognition` @dc60fc6 emits IPA symbols directly (35 phones + blank/pad/unk). Expected
pronunciations (espeak-ng 1.52 IPA from the teka_audio planner, later lingref) are folded onto the model set before
alignment. Confusable groups (minor, never critical): e/ɛ, o/ɔ, ø/œ/ə, ɛ̃/œ̃, y/w. Schwa and glide insertions or
deletions are minor. Critical: consonant missing/added/substituted, nasal vowel <-> oral vowel.
For the linguistic stream (lingref): please emit IPA from this inventory (plus ɥ, ɑ, which are folded) so variants
compare 1:1.

| Model phone | IPA | class |
|---|---|---|
| a | a | vowel |
| b | b | consonant |
| d | d | consonant |
| e | e | vowel |
| f | f | consonant |
| i | i | vowel |
| j | j | glide |
| k | k | consonant |
| l | l | consonant |
| m | m | consonant |
| n | n | consonant |
| o | o | vowel |
| p | p | consonant |
| s | s | consonant |
| t | t | consonant |
| u | u | vowel |
| v | v | consonant |
| w | w | glide |
| y | y | vowel |
| z | z | consonant |
| ø | ø | vowel |
| ŋ | ŋ | consonant |
| œ | œ | vowel |
| œ̃ | œ̃ | vowel (nasal) |
| ɑ̃ | ɑ̃ | vowel (nasal) |
| ɔ | ɔ | vowel |
| ɔ̃ | ɔ̃ | vowel (nasal) |
| ə | ə | vowel |
| ɛ | ɛ | vowel |
| ɛ̃ | ɛ̃ | vowel (nasal) |
| ɡ | ɡ | consonant |
| ɲ | ɲ | consonant |
| ʁ | ʁ | consonant |
| ʃ | ʃ | consonant |
| ʒ | ʒ | consonant |

| espeak-ng IPA (expected) | folded to | why |
|---|---|---|
| ɑ | a | no back a in model |
| ɐ | a | no ɐ in model |
| ɥ | y | no ɥ in model (CV labels): nearest y |
| g | ɡ | ASCII g vs IPA ɡ |
| r | ʁ | uvular in French |
| ʀ | ʁ | uvular |
| ɜ | ə | central vowel |
| ʲ | (dropped) | diacritic |
| x | ʁ | rare espeak fallback |
