# Narration pipeline 07-D: versioned lexicon, rule registry, narration markup

Pipeline `teka-audio-prep/0.8.0-d` (extends `tools/audio-prep/teka_audio`; nothing rewritten). Lexicon
`teka-lexicon/2026.12.09-d1` (`tools/audio-prep/config/lexicon.json`), rules `teka-rules/2026.12.09-d1`
(`tools/audio-prep/config/pronunciation-rules.json`). Every plan and every provenance record carries both versions with
the SHA-256 of the two files and of `config/pauses.json`, the displayed-text SHA-256, the narration markup and its
SHA-256, engine, voice, model/config digests, seed, settings and output hash (`render.py`, `PROVENANCE_REQUIRED`).

## Layers

1. **Displayed text** (never changed).
2. **Narration markup** (`teka_audio/markup.py`), the separately reviewed authoring field the audio standard asks for.
   Tags: `{lettre:R}` letter name; `{phoneme:s}` sustained phoneme (recording slot, never the letter name); `{son:animal.chat}`
   real licensed recording; `{imitation:miaou}` the narrator's voice imitation (spoken, labelled); `{pause:450}` explicit
   pause; `{ipa:plˈys|plus}` reviewed per-word override. `auto_markup()` derives it deterministically from the displayed
   text (quoted phoneme spellings « sss » « ch » « mmm », letter names, imitation words); an override is written in the
   package spec (`listening/samples-07d.json`, e.g. MS 1204-3 « natte,{pause:450} patte »). `strip(markup)` must give
   back the displayed text exactly (the package refuses otherwise).
3. **Context rules** (`teka_audio/rules.py`), each registered in `pronunciation-rules.json` with layer, status
   (standard / owner decision / variation + project choice / synthesis fix), forms, justification, citations and
   executable examples.
4. **Pure SSML view** (`markup.to_ssml`, SSML 1.1 + `teka:` namespace): no voice, no espeak; letter names as
   `say-as characters` + IPA, phonemes and real sounds as `<audio src="teka:slot/…">` / `teka:sound/…`, imitations as
   `say-as interpret-as="teka:voice-imitation"`, rule decisions as `<phoneme ph=… teka:rule=…>`, pauses as
   `<break time=… teka:kind=…>` from the grade policy. Shown on the review page per screen.
5. **Plan + synthesis** (`plan.Planner.build_markup` -> `render.render`): Piper, voice B (`siwis-07b-poc`, provisional,
   not approved), per-grade length scale PS 1.28 / MS 1.15 / GS 1.10, deterministic seed from the plan digest, append-only
   content-addressed store.

## « plus »: context, never one rule

| Rule | Context | Form | Status | Sources |
|---|---|---|---|---|
| PLUS-PROPER-NOUN | before a proper noun (« plus Oka ») | [ply] | standard (07-D, new) | OQLF, Larousse |
| PLUS-NEG | « ne… plus » | [ply]; [plyz] + vowel; plyː group-final | standard + synthesis fix | OQLF, Larousse, owner 07-B B-NEG |
| PLUS-ADD | « deux plus trois » | [plys] | standard | OQLF, Larousse |
| PLUS-NON-NI | « non plus », « ni plus ni moins », 2nd « plus » of « de plus en plus » | [ply] | standard (07-D split) | OQLF, Larousse |
| PLUS-LOCUTION-VAR | « en plus », « de plus », « au plus », « sans plus » | [ply] (plyː group-final) | **variation**: OQLF « on peut aussi » [ply]; TLFi records [plys] at a pause, Martinet-Walter « sans plus » [plys] for a majority; project keeps [ply], reviewer may change; author can force with `{ipa:}` | OQLF, TLFi |
| PLUS-LE-DE | « le plus de » | [plys] | owner decision (07-A U07/U15) | owner; OQLF; Larousse « le plus [s] » |
| PLUS-DE-QUANTITY | affirmative « plus de » (« il y a plus de bananes ») | [plys] | owner decision, accepted on I-PS-POS-OQLF-07c (07-C export) | owner; OQLF lists [ply] as also possible |
| PLUS-QUE | « plus que » | [plys] | owner decision (07-A U17); OQLF « parfois » [plys] | owner, OQLF, Larousse, TLFi |
| PLUS-OU-MOINS | « plus ou moins » | [plyz] | standard | OQLF |
| PLUS-PAUSE | « davantage » before a pause | [plys] | standard | OQLF, Larousse |
| PLUS-V / PLUS-C | before vowel / consonant or h aspiré | [plyz] / [ply] | standard | OQLF |

Change in 07-D: the former PLUS-FIXED grouped « non plus » (fixed [ply]) with « en plus / de plus » (legitimate
variation). It is split so the registry states the variation honestly; the produced forms are unchanged.

## Other contextual rules (all in the registry with examples)

Numbers (NUM-CINQ-SIX-DIX-HUIT: six/dix [si]/[siz]/[sis] by role; cinq keeps [k], held before a consonant by owner
choice; huit), digits spoken for the plan only (« le 5 » -> cinq [sɛ̃k]); liaisons (required kept by espeak, LIAISON-TU-VERB
excluded, optional liaisons after plural nouns/verbs omitted for clarity); elision as written (tokenizer, OQLF elision
pages); synthesis fixes STOP-HOLD, FRIC-HOLD-Z, HIATUS-NASAL-JOIN, IMPERATIVE-CLITIC; pauses (PAUSE-POLICY: sentence,
colon, semicolon, short quoted words, enumeration and counting items, ellipsis; ordinary commas not split). 07-D:
an enumeration ending « X et Y » counts as two items (« M, L, S et R », « les sandales, la chemise, le pantalon »).

## Sources (read 2026-12-09)

- OQLF, Banque de dépannage linguistique, Prononciation de plus:
  https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus
- CNRTL / TLFi, « plus », Prononc. et Orth. (Straka, Barbeau-Rodhe, Warnant, Martinet-Walter, Robert, Larousse de la
  langue française): https://www.cnrtl.fr/definition/plus
- Larousse, « plus », Difficultés: https://www.larousse.fr/dictionnaires/francais/plus/61811
- OQLF, cinq: https://vitrinelinguistique.oqlf.gouv.qc.ca/23135/la-prononciation/prononciation-des-nombres/prononciation-de-cinq
- OQLF, six et dix: https://vitrinelinguistique.oqlf.gouv.qc.ca/23137/la-prononciation/prononciation-des-nombres/prononciation-de-six-et-dix
- OQLF liaisons obligatoires / facultatives / interdites:
  https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires ·
  https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives ·
  https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites
- OQLF élision obligatoire / interdite:
  https://vitrinelinguistique.oqlf.gouv.qc.ca/21737/lorthographe/elision-et-apostrophe/elision-obligatoire ·
  https://vitrinelinguistique.oqlf.gouv.qc.ca/21745/lorthographe/elision-et-apostrophe/elision-interdite
- W3C SSML 1.1: https://www.w3.org/TR/speech-synthesis11/

Not consulted: the Académie française dictionary entry for « plus » and Grevisse (no accessible authoritative page found
in this session). The registry cites only pages actually read.

## Tests

`tools/audio-prep/tests/test_p07d.py`: registry completeness (every code rule registered with justification, citation
and at least one example), citation keys resolve, every pure example executed (47+ cases, text -> markup -> rule and
phonemes), « plus » produces all three forms from six or more rules, markup parsing/validation, auto-markup (letter vs
phoneme vs imitation; « Chaque lettre a deux formes » is a verb), strip = displayed text, SSML well-formed with grade
pauses, numbers, quoted pauses, elision, determinism; in the container: voice examples, plan versions, explicit pause,
provenance fields; ledger import (0 mismatches). Host: `cd tools/audio-prep && python3 -m unittest tests.test_p07d`.
Container: `tools/audio-prep/run-tests.sh`.

Automated tests prove the text -> markup -> plan logic only. Whether the audio sounds right is decided by listening.
