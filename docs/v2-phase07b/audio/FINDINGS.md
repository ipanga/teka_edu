# Phase 07-B audio: findings from the owner's 07-A listening comments

Written by the integrator from the audio work's final report (the audio branch could not write this file).
"Candidate fix" = implemented and rendered, **not accepted** until heard (gate G5b/G6). Sample ids refer to the
listening page (http://127.0.0.1:4397/, build `0a0b38e2f19c54d2`); sha256 values are in
`teka_edu-evidence/phase07b-audio/package-manifest.json`. Voice B (optimized siwis) is the provisional reference
only: a preference is not an approval, and the siwis rights questions remain open.

Votes (owner export, reconciled, see `owner-decisions-07a.json`): A 6/25, B 12/25, C 7/25; « pas clair »: A 0, B 0, C 17.

| # | Owner comment (07-A) | Cause | 07-B candidate fix | Samples | Status |
|---|---|---|---|---|---|
| 1 | U04 A+B: « mangue » heard as « manque » | Phonemes are right (`mˈɑ̃ɡ`). Before the [s] of « sont » the model shortens and devoices [ɡ]: 35 ms, voicing 0.16 (≈ the [k] of « manque », 0.17). « une mangue » alone: 81 ms, 0.43 | Rule STOP-HOLD: final [ɡ] held (`ɡː`) before a voiceless consonant; voicing 0.36 | A-U04, E-MANGUE, I-MS-PROMPT, I-MS-POS | Candidate; fallback is an adult recording |
| 2 | U07, U15: « plus » should be « pluss » | espeak always gives `ply` | Context rules for « plus »; « le plus de » → [plys] (owner's request; OQLF does not cover this case) | A-U07, A-U15, section B, I-PS-* | Candidate |
| 3 | U07: small pause after « Où » | No boundary; « Où y » glides | Micro-pause (PS 60 / MS 50 / GS 40 ms planned), never across a liaison | A-U07 | Candidate |
| 4 | U09 B: pause between « pain » and « main » | B split commas at 200 ms only | Pause around short quoted words (PS 300 / MS 260 / GS 220 ms) | A-U09, E-* | Candidate; scored pairs still need a recording |
| 5 | U11, U12, U14, U20: unnatural rhythm | B split every comma into its own call and slowed MS/GS to 1.20/1.14 | Split only at sentence ends, « : », « ; », « … », quotes, enumerations, counting; MS/GS 1.15/1.10; PS 1.28 | A-U11, U12, U14, U20, U03 | Candidate |
| 6 | U12, U16: [k] of « cinq » weak | Short before a consonant (81 ms vs 151 ms isolated) | « cinq » before a consonant → `sˈɛ̃kː` | A-U12, A-U16, I-MS-POS | Candidate |
| 7 | U13 A: pause after « Écoute »; liaison | No colon split; optional liaisons made | Colon pause; optional liaison after plural nouns and verbs not made | A-U13 | Candidate |
| 9 | U17 A: « plus que » → [plys] | `ply`; pronoun « six » `sˈiz` | PLUS-QUE → [plys]; pronoun « six » → [sis] | A-U17, C-PRON, I-GS-INTRO | Candidate |
| 10 | U18 A+B: liaison and rhythm (« lettre T en capitale ») | Letter name runs into « en » | Micro-pause after letter names | A-U18 | Candidate; which liaison did the owner hear? |
| 11 | U19 C: end of « debout » cut | 07-A trim at −48 dB, 43 ms tail, 10 ms fade | Trim −55 dB, 90 ms tail, 25 ms fade; test: every chunk ends below −30 dB | A-U19 | Candidate |
| 12 | U22 B: pauses after « : » and before quotes | No pause around « parce que » | Quote and colon pauses; « parce que » one group | A-U22 | Candidate |
| 13 | U24, U25: « sss » read « ès-ès-ès » | espeak reads letter names; Piper cannot hold [s] (≈0.16 s) | Recording slot `phoneme.s.sustained`; strict rendering refuses; preview uses 0.9 s silence | A-U24, A-U25, G-S-DIAG, G-CARD-S, H-CARD-SERPENT | **Needs a real recording** (adult speaker, written release) |
| 14 | U25: « ch » read « sèsh » | espeak reads letter names | Recording slot `phoneme.ch.sustained`; G-LETTERS gives the letter names separately | A-U25, G-LETTERS, G-CARD-CH | **Needs a recording + owner clarification** |
| 15 | U25: « chut » without [t] | espeak 1.52 `ʃˈy` | Lexicon `chut` → `ʃˈyt` | A-U25 | Candidate |
| 16 | U03 A: a bit fast (PS) | PS 1.15 | PS 1.28 and 420 ms sentence pause | A-U03 | Candidate |
| 17 | C unclear on 17/25 | UPMC Jessica voice | Not carried forward (evaluation only, licence not confirmed) | — | Closed for 07-B |

(U15 is covered by row 2; there is no row 8.)

## Other topics investigated

- « plus » rule order (OQLF): PLUS-NEG > PLUS-ADD > PLUS-FIXED > PLUS-LE-DE (owner) > PLUS-DE-QUANTITY (07-B
  proposal, can be switched off) > PLUS-QUE (owner) > PLUS-OU-MOINS > PLUS-PAUSE > PLUS-V > PLUS-C. Negation is
  detected within the clause: « Il n'y en a plus » [ply], « il y en a plus » [plys].
- Numbers: six/dix determiners [si]/[di] before a consonant, [siz]/[diz] before a vowel; pronoun or group end
  [sis]/[dis]; huit [ɥi] before a consonant, [ɥit] otherwise; cinq keeps its [k]; one pause per number when counting.
- Liaisons: required ones kept and never broken by a pause (tested); removed: « tu sais utiliser » and optional
  liaisons after plural nouns.
- Ellipsis « … » glued words in espeak; 77 of 4,345 distinct lesson transcripts failed word mapping (mostly ellipses
  and « parce que »); an ellipsis is now a split with a pause (F-ELLIPSIS).
- Imperative + pronoun (« Recolle-les », « Range-la »): detached, stressed pronoun.

## Measurements (Piper alignments, length 1.2, noise 0.4/0, 5 runs each; `capabilities/experiments.json`)

| Case | Mean duration | Mean voicing |
|---|---|---|
| « une mangue » [ɡ] | 81 ms | 0.43 |
| « il manque » [k] | 116 ms | 0.17 |
| « les mangues sont » [ɡ], default | 35 ms | 0.16 |
| « les mangues sont » [ɡ], `ɡː` | 35 ms | 0.36 |
| « cinq graines » [k], default | 81 ms | — |
| « cinq graines » [k], `kː` | 93 ms | — |
| « cinq » isolated [k] | 151 ms | — |

Signals for choosing candidates only, not proof of what a listener hears.

## Owner questions

1. U25 « ch » should be « cé-ash »: should the narrator say the **sound** [ʃ] or the **letter names**? (G-LETTERS helps decide.)
2. « plus de » without negation: 07-B proposes [plys]; the OQLF gives [ply]. Both rendered: I-PS-POS and I-PS-POS-OQLF.

## Not done

No authorized recordings exist (phoneme, pair and animal items stay blocked); siwis rights open; the 4,499 lesson
clips were **not** regenerated (a future regeneration yields new versions that need new listening); only [ɡ] was
measured for « mangue »; the listening page was checked in Brave only.
