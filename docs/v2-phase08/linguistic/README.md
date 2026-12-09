# Phase 08 — French linguistic reference engine (`teka_audio.lingref`)

Stream: Phase 08 LINGUISTIC (branch `claude/v2-p08-linguistic`). Status: **automated reference only** — no
listening, no educator or French-fluent review has taken place; nothing here is a human approval.

| item | value |
|---|---|
| package | `tools/audio-prep/teka_audio/lingref/` (`engine.py`, `phones.py`, `corpus.py`, `__main__.py`) |
| rule registry | `tools/audio-prep/config/lingref/rules.json` — `teka-lingref-rules/2026.12.09-p08.1` (88 rules) |
| reference lexicon | `tools/audio-prep/config/lingref/lexicon.json` — `teka-lingref-lexicon/2026.12.09-p08.1` |
| synthesis registry (unchanged) | `config/pronunciation-rules.json` `teka-rules/2026.12.09-d1.1`, `config/lexicon.json` `teka-lexicon/2026.12.09-d1` |
| tests | `tools/audio-prep/tests/test_p08_lingref.py` |
| corpus evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/linguistic/` |

## What it is (and is not)

The synthesis pipeline (`plan.py` + `rules.py`) decides ONE phoneme string per word. The reference engine says
which pronunciations are **acceptable French** for the same text, with sources, so that automated audio QA never
rejects correct French (optional liaisons, schwa deletion, regional-neutral timbres, owner-chosen variants) and can
flag what is really wrong. Principles (registry `principles`):

- every acceptable pronunciation is listed; correctness is never « pronounce every letter »;
- variation recorded by OQLF / TLFi gives several variants, all accepted;
- an owner choice is an accepted variant, not the only correct French unless a reference says so;
- uncertain pronunciations (character names, onomatopoeia, orthographic vs oral syllables) are HUMAN-REVIEW items,
  never errors.

It never changes what the synthesis requests. Verified: synthesis signatures (speech phonemes, pauses, slots, voice
settings; `package_d.signature`) of the 70 screens of the 07-D set, the 16 07-D.1 content candidates and all 4,665
September–January narration texts are identical between `f7b27be` and this branch (0 differences), and equal to the
values recorded in 07-D.1 (`phase07d1/audio/checks/signatures-new.json`, `content-candidates/candidates-new.json`).

## Interface

```python
from teka_audio.lingref import expect
ex = expect("Il y a six oranges.", "PS", context=None)   # dict, JSON-serialisable
```

`context` (optional): `markup` — reviewed narration markup to use instead of `auto_markup(text)`; `planner` — a
`teka_audio.plan.Planner` (default: the pinned Piper voice planner when available, i.e. in the toolbox container;
`None` forces **rules-only** mode: no synthesis request, only rule-decided forms).

Top-level keys: `schema` (`teka-v2-lingref-expectation/1`), `grade`, `text`, `normalizedText`, `markup`, `mode`
(`planner` | `rules-only`), `words`, `pauses`, `numbers`, `maths`, `humanReview`, `conflicts`, `textIssues`,
`rhythm`, `rule_hits`, `versions`, `phoneEquivalences`, `fingerprint` (sha256 of the canonical JSON of everything
else: `sort_keys`, compact separators, UTF-8).

`words[]` (one per spoken group: an elided clitic is part of its word, « l’oiseau »):

| key | meaning |
|---|---|
| `index`, `surface`, `normalized`, `spoken` | position, displayed form, lower-case form, spoken form (digits expanded) |
| `kind` | `word` · `letter_name` · `sustained_sound_slot` (« le son sss ») · `real_sound_slot` |
| `slot` | for slots: `soundId`, `phone`, `sustained` — no IPA variants: a recording, never the letter name |
| `variants` | list of phone lists, ALL acceptable; `variants[0]` = the synthesis request when it is acceptable |
| `requested`, `request_ok` | phones the synthesis asks for (planner mode) and whether they are acceptable |
| `liaison_after`, `liaison_consonant` | `obligatory` · `optional` · `forbidden` · `none`; the consonant (z t n ʁ p k v) |
| `elision` | `{form: "l'", full: ["le","la"], before}` or null |
| `silent_letters` | notes (final consonants, -ent, -er, e, h muet / aspiré) |
| `human_review`, `imitation`, `rule_hits`, `notes` | flags, rule ids, rule notes |

`pauses[]`: `{after_word_index, kind, required, planned_ms, rule_id}`; kinds `sentence` · `question` ·
`exclamation` · `colon` · `semicolon` · `quote` · `enumeration` · `counting` · `ellipsis` · `micro` (recommended,
`required:false`) · `explicit` · `comma` (`required:false`: ordinary commas are not split). `numbers[]`: digits with
spoken form and `cardinal`/`ordinal`; `maths[]`: operators between numbers (plus [plys], moins [mwɛ̃], fois [fwa]).
`conflicts[]`: `{word_index, surface, requested, expected, rule_id, source_url, synthesis_rule, …}` — a synthesis
request outside the acceptable variants (suspected defect). `rule_hits[]`: `{rule_id, source_url, rationale,
word_index}`.

Comparison rule for QA: phones are compared modulo `phoneEquivalences` (e/ɛ, o/ɔ, ø/œ, a/ɑ, ɛ̃/œ̃, ɲ/nj, ɥ/y).
espeak-ng (fr) writes the glide [ɥ] as « y » before a vowel (« nuit » nyˈi): requests are converted to ɥ.

CLI (toolbox container for planner mode; `--rules-only` anywhere):

```sh
tools/audio-prep/run-docker.sh <out> python -m teka_audio.lingref expect --text "Il y a six oranges." --grade PS
python3 -m teka_audio.lingref expect --text "…" --grade GS --rules-only        # host, from tools/audio-prep
python -m teka_audio.lingref batch --in texts.jsonl --out expectations.jsonl     # lines {id,text,grade[,markup]}
python -m teka_audio.lingref inventory | rules
tools/audio-prep/run-docker.sh <out> python -m teka_audio.lingref.corpus        # Sep–Jan corpus -> <out>
```

## How to extend (new month, new words)

1. Run the corpus runner on the new month (add the month folder to `corpus.MONTHS`); read `SUMMARY.md`:
   conflicts, human-review items, `rulesNeverHit`.
2. New proper name / local word (DRC places, foods, Lingala greetings…): add it to `lexicon.json` `properNames`
   (`humanReview: true` until the owner or a French-fluent reviewer fixes the intended pronunciation) or `cultural`
   with a dictionary source. Never guess a pronunciation as « correct ».
3. New exception or homograph: add a lexicon entry (`ipa` = every acceptable form, `source` URL, `why`) or a rule
   function in `engine.py` + a registry entry with `sources`, `rationale`, positive AND negative `examples`.
   `tests/test_p08_lingref.py` fails if a rule id exists on one side only or has no examples.
4. Bump `version` + `changelog` of the registry / lexicon; the version is part of every fingerprint.
5. If a defect needs a synthesis correction, change `config/pronunciation-rules.json` / `rules.py` separately, list
   the voice-request change per media id (signature comparison), and get the owner's go-ahead before any re-render.

## Rule registry

Sources: OQLF Banque de dépannage linguistique (liaisons obligatoires / facultatives / interdites, plus, six/dix,
cinq, huit, vingt, sept/neuf, e muet, h aspiré, t euphonique, élision, août), CNRTL/TLFi entries (one URL per
lexicon entry), Larousse (maracas), Wiktionnaire (ding), the Teka audio quality standard, the pause policy and owner
decisions. Full text, rationale and examples: `config/lingref/rules.json`.

| category | rules | ids |
|---|---|---|
| plus | 10 | LR-PLUS-ADDITION, LR-PLUS-FIXED-PLY, LR-PLUS-LIAISON-PLYZ, LR-PLUS-PROPER-NOUN, LR-PLUS-NEGATION, LR-PLUS-LOCUTION-VARIATION, LR-PLUS-PAUSE, LR-PLUS-QUE, LR-PLUS-DE-QUANTITY, LR-PLUS-CONSONANT |
| numbers | 9 | LR-NUM-SIX-DIX, LR-NUM-CINQ, LR-NUM-HUIT, LR-NUM-NEUF, LR-NUM-SEPT, LR-NUM-VINGT, LR-NUM-DIX-COMPOUND, LR-NUM-ORDINAL, LR-NUM-DIGITS |
| maths | 2 | LR-MATH-OPERATOR, LR-MATH-SYMBOL |
| homograph | 8 | LR-HOMOGRAPH-EST, LR-HOMOGRAPH-TOUS, LR-HOMOGRAPH-FILS, LR-HOMOGRAPH-OS, LR-HOMOGRAPH-SENS, LR-HOMOGRAPH-AS, LR-HOMOGRAPH-ENT, LR-HOMOGRAPH-EN-FAIT |
| exceptions | 2 | LR-LEX-EXCEPTION, LR-FOREIGN-PHONE |
| cultural | 1 | LR-LEX-CULTURAL |
| names | 2 | LR-PROPER-NAME, LR-ONOMATOPOEIA |
| letters | 6 | LR-LETTER-NAME, LR-MARKUP-IPA, LR-PHONEME-SLOT, LR-REAL-SOUND-SLOT, LR-SOUND-VOWEL, LR-SYLLABLE-ORAL |
| liaison | 27 | LR-LIAISON-OBLIG-DETERMINER, LR-LIAISON-OBLIG-ADJECTIVE, LR-LIAISON-OBLIG-PRONOUN, LR-LIAISON-OBLIG-PREPOSITION, LR-LIAISON-OBLIG-ADVERB, LR-LIAISON-OBLIG-LOCUTION, LR-LIAISON-OBLIG-INVERSION, LR-T-EUPHONIQUE, LR-LIAISON-FORBIDDEN-ET, LR-LIAISON-FORBIDDEN-PUNCT, LR-LIAISON-FORBIDDEN-SINGULAR, LR-LIAISON-FORBIDDEN-H-ASPIRE, LR-LIAISON-FORBIDDEN-NUMERAL, LR-LIAISON-FORBIDDEN-YW, LR-LIAISON-FORBIDDEN-TU-VERB, LR-LIAISON-FORBIDDEN-PREP, LR-LIAISON-OPTIONAL-PLURAL, LR-LIAISON-OPTIONAL-ETRE, LR-LIAISON-OPTIONAL-VERB, LR-LIAISON-OPTIONAL-INFINITIVE, LR-LIAISON-OPTIONAL-CONJ, LR-LIAISON-OPTIONAL-ADVERB, LR-LIAISON-OPTIONAL-PREPOSITION, LR-LIAISON-OPTIONAL-LOCUTION, LR-LIAISON-OPTIONAL-PROPER-NAME, LR-LIAISON-UNCLASSIFIED, LR-LIAISON-FORBIDDEN-NUMBER-NAME |
| schwa | 3 | LR-SCHWA-OPTIONAL, LR-SCHWA-KEPT, LR-SCHWA-EPENTHETIC |
| silent | 4 | LR-SILENT-FINAL, LR-H-INITIAL, LR-SILENT-ENT-VERB, LR-HIATUS-GLIDE |
| elision | 3 | LR-ELISION, LR-ELISION-REQUIRED, LR-ELISION-FORBIDDEN |
| pause | 11 | LR-PAUSE-SENTENCE, LR-PAUSE-COLON, LR-PAUSE-SEMICOLON, LR-PAUSE-QUOTE, LR-PAUSE-ENUMERATION, LR-PAUSE-COUNTING, LR-PAUSE-ELLIPSIS, LR-PAUSE-MICRO, LR-PAUSE-EXPLICIT, LR-PAUSE-COMMA, LR-RHYTHM-GRADE |

### Rule registry (id, status, title, sources)

| id | status | title | sources |
|---|---|---|---|
| LR-PLUS-ADDITION | standard | plus = signe de l'addition : [plys] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-PLUS-FIXED-PLY | standard | non plus, ni plus ni moins, 2e plus de « de plus en plus » : [ply] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-PLUS-LIAISON-PLYZ | standard | plus devant voyelle (davantage), plus ou moins, qui plus est, 1er plus de « de plus en plus » : [plyz] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-PLUS-PROPER-NOUN | standard | plus devant un nom propre : [ply], pas de liaison | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-PLUS-NEGATION | standard | négation ne… plus : [ply], [plyz] devant voyelle | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-PLUS-LOCUTION-VARIATION | variation | en plus, de plus, au plus, sans plus, bien plus : [ply] ou [plys] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus<br>https://www.cnrtl.fr/definition/plus |
| LR-PLUS-PAUSE | standard | plus (davantage) en fin de groupe ou accentué, « il y a plus » : [plys] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-PLUS-QUE | variation | plus que (comparaison) : [plys] ou [ply] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus<br>owner 07-A U17 (config/pronunciation-rules.json PLUS-QUE) |
| LR-PLUS-DE-QUANTITY | variation (owner choice) | plus de (quantité, sans ne) / le plus de : [plys] ou [ply] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus<br>owner 07-B.1 export 2026-12-08 PS 1202-3 ; Phase 01 gs01.q1/q4 |
| LR-PLUS-CONSONANT | standard | plus (davantage, comparatif) devant consonne : [ply] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-NUM-SIX-DIX | standard | six, dix : [sis]/[siz]/[si], [dis]/[diz]/[di] selon l'emploi | https://vitrinelinguistique.oqlf.gouv.qc.ca/23137/la-prononciation/prononciation-des-nombres/prononciation-de-six-et-dix |
| LR-NUM-CINQ | standard | cinq : [sɛ̃k] ; déterminant devant consonne [sɛ̃k] ou [sɛ̃] | https://vitrinelinguistique.oqlf.gouv.qc.ca/23135/la-prononciation/prononciation-des-nombres/prononciation-de-cinq<br>owner 07-A U12/U16 |
| LR-NUM-HUIT | standard | huit : [ɥit], [ɥi] devant consonne (déterminant) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23149/la-prononciation/prononciation-des-nombres/prononciation-de-huit |
| LR-NUM-NEUF | standard | neuf : [nœf], [nœv] devant ans, heures, hommes, autres | https://vitrinelinguistique.oqlf.gouv.qc.ca/23136/la-prononciation/prononciation-des-nombres/prononciation-de-sept-et-neuf |
| LR-NUM-SEPT | standard | sept : [sɛt] (p muet, t prononcé) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23136/la-prononciation/prononciation-des-nombres/prononciation-de-sept-et-neuf |
| LR-NUM-VINGT | standard | vingt : [vɛ̃], [vɛ̃t] devant voyelle et de 21 à 29 ; t muet dans quatre-vingt-x | https://vitrinelinguistique.oqlf.gouv.qc.ca/23141/la-prononciation/prononciation-des-nombres/prononciation-de-vingt |
| LR-NUM-DIX-COMPOUND | standard | dix-sept [disɛt], dix-huit [dizɥit], dix-neuf [diznœf] | https://vitrinelinguistique.oqlf.gouv.qc.ca/la-prononciation/prononciation-des-nombres<br>https://www.cnrtl.fr/definition/dix |
| LR-NUM-ORDINAL | standard | 1er, 1re, 2e… : lecture ordinale (premier, deuxième) | https://vitrinelinguistique.oqlf.gouv.qc.ca/la-prononciation/prononciation-des-nombres<br>config/pronunciation-rules.json ORDINAL-DIGITS (07-D.1) |
| LR-NUM-DIGITS | standard | chiffres : lecture cardinale (5 = cinq) | https://vitrinelinguistique.oqlf.gouv.qc.ca/la-prononciation/prononciation-des-nombres<br>teka_audio/numbers.py |
| LR-MATH-OPERATOR | standard | opérateurs : plus [plys], moins [mwɛ̃], fois [fwa] entre deux nombres | https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus<br>https://www.cnrtl.fr/definition/moins |
| LR-MATH-SYMBOL | standard | symbole mathématique (+ = ×) dans le texte : écrire la lecture orale | TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-HOMOGRAPH-EST | standard | est : verbe [ɛ] (ou [e]) / nom (point cardinal) [ɛst] | https://www.cnrtl.fr/definition/est |
| LR-HOMOGRAPH-TOUS | standard | tous : pronom [tus] / déterminant [tu] | https://www.cnrtl.fr/definition/tout |
| LR-HOMOGRAPH-FILS | standard | fils : enfant [fis] / fils à coudre [fil] | https://www.cnrtl.fr/definition/fils |
| LR-HOMOGRAPH-OS | standard | os : singulier [ɔs], pluriel [o] ou [ɔs] | https://www.cnrtl.fr/definition/os |
| LR-HOMOGRAPH-SENS | standard | sens : nom [sɑ̃s] / verbe sentir [sɑ̃] | https://www.cnrtl.fr/definition/sens |
| LR-HOMOGRAPH-AS | standard | as : verbe avoir [a] / nom [ɑs] | https://www.cnrtl.fr/definition/as |
| LR-HOMOGRAPH-ENT | standard | couvent, président… : verbe (-ent muet) / nom ([ɑ̃]) | https://www.cnrtl.fr/definition/couvent<br>https://www.cnrtl.fr/definition/président |
| LR-HOMOGRAPH-EN-FAIT | variation | en fait : [fɛt] (usage) ou [fɛ] | https://www.cnrtl.fr/definition/fait |
| LR-LEX-EXCEPTION | standard | mots à prononciation exceptionnelle (monsieur, femme, second, oignon, album, août, œufs, aiguille…) | https://www.cnrtl.fr/definition/<br>config/lingref/lexicon.json exceptions |
| LR-LEX-CULTURAL | standard | vocabulaire culturel du corpus (okapi, manguier, tam-tam, pirogue, marmite, natte…) | https://www.cnrtl.fr/definition/<br>config/lingref/lexicon.json cultural |
| LR-PROPER-NAME | human-review | prénoms des personnages : prononciation voulue non consignée (HUMAN-REVIEW) | TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-ONOMATOPOEIA | human-review | onomatopées et graphies allongées (tchic, tuuut, ding, boum, bêê) : HUMAN-REVIEW | owner decision OWN-2026-12-08-07C-AUDIO (config/lexicon.json imitations)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-LETTER-NAME | standard | nom de lettre (« la lettre R » [ɛʁ]) : jamais le phonème | owner decision OWN-2026-12-08-PHONEME-NOT-LETTER (config/lexicon.json)<br>https://www.cnrtl.fr/definition/e |
| LR-MARKUP-IPA | standard | phonèmes imposés par l'auteur ({ipa:…/mot}) | config/pronunciation-rules.json MARKUP-IPA |
| LR-PHONEME-SLOT | standard | phonème annoncé (« le son sss », « le son « s » ») : son tenu enregistré, jamais le nom de la lettre | owner decision OWN-2026-12-08-PHONEME-NOT-LETTER (config/lexicon.json) |
| LR-REAL-SOUND-SLOT | standard | son réel ({son:…}) : enregistrement sous licence, jamais synthétisé | owner decision OWN-2026-12-08-07C-AUDIO (config/lexicon.json imitations) |
| LR-SOUND-VOWEL | standard | voyelle annoncée comme son (« le son « a » ») : la voyelle | owner decision OWN-2026-12-08-PHONEME-NOT-LETTER (config/lexicon.json) |
| LR-SYLLABLE-ORAL | standard | syllabes d'un mot dites une à une : syllabes ORALES (cho-co-la, pas « lat ») | https://vitrinelinguistique.oqlf.gouv.qc.ca/fiche-gdt/fiche/8361457/syllabe<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/24496/la-prononciation/prononciation-de-certaines-lettres/prononciation-du-e-muet<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-LIAISON-OBLIG-DETERMINER | standard | liaison obligatoire déterminant + nom/adjectif | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OBLIG-ADJECTIVE | standard | liaison obligatoire adjectif antéposé + nom | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OBLIG-PRONOUN | standard | liaison obligatoire pronom + verbe / pronom + pronom | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OBLIG-PREPOSITION | standard | liaison obligatoire après une préposition d'une syllabe (dans, chez, sans, sous, en) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OBLIG-ADVERB | standard | liaison obligatoire après « très » | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OBLIG-LOCUTION | standard | liaison obligatoire dans les locutions (petit à petit, tout à coup, de temps en temps, les uns) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OBLIG-INVERSION | standard | inversion verbe-pronom (est-il, sont-ils, fait-on) : [t] obligatoire | https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/22513/la-prononciation/prononciation-de-certaines-lettres/emploi-du-t-euphonique |
| LR-T-EUPHONIQUE | standard | t euphonique (a-t-il, va-t-elle) : [t] prononcé | https://vitrinelinguistique.oqlf.gouv.qc.ca/22513/la-prononciation/prononciation-de-certaines-lettres/emploi-du-t-euphonique |
| LR-LIAISON-FORBIDDEN-ET | standard | liaison interdite après « et » | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites |
| LR-LIAISON-FORBIDDEN-PUNCT | standard | liaison interdite après une ponctuation | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites |
| LR-LIAISON-FORBIDDEN-SINGULAR | standard | liaison interdite après un nom (ou adjectif) singulier | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites |
| LR-LIAISON-FORBIDDEN-H-ASPIRE | standard | liaison interdite devant h aspiré | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/22203/la-prononciation/prononciation-de-certaines-lettres/la-prononciation-du-h-aspire |
| LR-LIAISON-FORBIDDEN-NUMERAL | standard | liaison interdite devant onze, huit (numéraux) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites |
| LR-LIAISON-FORBIDDEN-YW | standard | liaison interdite devant certains mots en [j] ou [w] (oui, yaourt, ouistiti) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites |
| LR-LIAISON-FORBIDDEN-TU-VERB | standard | liaison interdite après un verbe à la 2e personne en -s | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites<br>Phase 01 owner ui.tuto.3 |
| LR-LIAISON-FORBIDDEN-PREP | standard | liaison interdite après vers, hors, selon, à travers | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires |
| LR-LIAISON-OPTIONAL-PLURAL | variation | liaison facultative après un nom pluriel | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-ETRE | variation | liaison facultative après être (est, c'est, sont, était) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-VERB | variation | liaison facultative après un verbe conjugué | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-INFINITIVE | variation | liaison facultative après un infinitif en -er | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-CONJ | variation | liaison facultative après quand, mais, dont, soit | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-ADVERB | variation | liaison facultative après pas, jamais, toujours, trop, beaucoup, bien, moins, tout | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-PREPOSITION | variation | liaison facultative après une préposition de plusieurs syllabes (après, avant, depuis, pendant) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-LOCUTION | variation | liaison facultative dans pas à pas, mot à mot, nez à nez | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-LIAISON-OPTIONAL-PROPER-NAME | variation | liaison facultative devant un prénom (hors déterminant) | https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus |
| LR-LIAISON-UNCLASSIFIED | variation | consonne de liaison possible, contexte non classé : facultative | https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives |
| LR-SCHWA-OPTIONAL | variation | e muet facultatif (chute possible si elle ne crée pas trois consonnes) | https://vitrinelinguistique.oqlf.gouv.qc.ca/24496/la-prononciation/prononciation-de-certaines-lettres/prononciation-du-e-muet |
| LR-SCHWA-KEPT | standard | e muet maintenu (trois consonnes, accentué, que interrogatif) | https://vitrinelinguistique.oqlf.gouv.qc.ca/24496/la-prononciation/prononciation-de-certaines-lettres/prononciation-du-e-muet |
| LR-SCHWA-EPENTHETIC | variation | e muet ajouté possible après groupe consonne + liquide devant consonne (arbre vert) | https://vitrinelinguistique.oqlf.gouv.qc.ca/24496/la-prononciation/prononciation-de-certaines-lettres/prononciation-du-e-muet |
| LR-SILENT-FINAL | standard | lettres finales muettes (s, x, t, d, p, -er, e) | https://www.cnrtl.fr/definition/<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/24496/la-prononciation/prononciation-de-certaines-lettres/prononciation-du-e-muet |
| LR-H-INITIAL | standard | h initial : muet (élision, liaison) ou aspiré (ni l'un ni l'autre) | https://vitrinelinguistique.oqlf.gouv.qc.ca/22203/la-prononciation/prononciation-de-certaines-lettres/la-prononciation-du-h-aspire<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/23078/la-prononciation/prononciation-de-certaines-lettres/mots-commencant-par-un-h-muet |
| LR-SILENT-ENT-VERB | standard | désinence -ent des verbes (3e pers. pluriel) muette | https://www.cnrtl.fr/definition/-ent<br>https://www.cnrtl.fr/definition/couvent |
| LR-ELISION | standard | élision écrite (l', d', qu', n'…) : un seul groupe phonique | https://vitrinelinguistique.oqlf.gouv.qc.ca/21737/lorthographe/elision-et-apostrophe/elision-obligatoire |
| LR-ELISION-REQUIRED | standard | élision obligatoire non écrite (« le enfant ») : défaut du texte | https://vitrinelinguistique.oqlf.gouv.qc.ca/21737/lorthographe/elision-et-apostrophe/elision-obligatoire |
| LR-ELISION-FORBIDDEN | standard | élision interdite devant h aspiré, huit, onze, oui | https://vitrinelinguistique.oqlf.gouv.qc.ca/21745/lorthographe/elision-et-apostrophe/elision-interdite |
| LR-PAUSE-SENTENCE | standard | pause de fin de phrase (. ? !) : requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-COLON | standard | pause après les deux-points de consigne : requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-SEMICOLON | standard | pause au point-virgule : requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-QUOTE | standard | pause autour d'un mot cité court (« … ») ou d'un enregistrement | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-ENUMERATION | standard | pause entre les éléments d'une énumération : requise ; pas de pause avant « et » final | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-COUNTING | standard | pause entre les nombres d'un comptage : requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-ELLIPSIS | standard | pause de suspension (…) : requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-MICRO | standard | micro-pause recommandée (après « Où » initial, après un nom de lettre) : non requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-PAUSE-EXPLICIT | standard | pause explicite de la narration ({pause:ms}) : requise | config/pronunciation-rules.json MARKUP-PAUSE<br>tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D) |
| LR-PAUSE-COMMA | standard | virgule ordinaire : pause courte possible, non requise | tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D)<br>TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu) |
| LR-RHYTHM-GRADE | standard | rythme selon le niveau (PS lent et clair, MS enchaîné court, GS phrasé naturel) | TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md (main checkout /Users/Apple/Documents/AppDev/Flutter/teka_edu)<br>tools/audio-prep/config/pauses.json (owner 07-A U07/U18/U19; pause policy 07-D) |
| LR-FOREIGN-PHONE | standard | phones étrangers dans la demande de synthèse (espeak a lu le mot en anglais : « coud » [kaʊd], « pull » [pʊl], « ding » [dɪŋ]) | https://www.cnrtl.fr/definition/coudre<br>https://www.cnrtl.fr/definition/pull<br>tools/audio-prep/teka_audio/lingref/phones.py INVENTORY |
| LR-HIATUS-GLIDE | variation | glide de transition [j] après [i] devant voyelle (« outil‿aide » [utijɛd]) : accepté | https://vitrinelinguistique.oqlf.gouv.qc.ca/la-prononciation/phenomenes-phonetiques |
| LR-LIAISON-FORBIDDEN-NUMBER-NAME | standard (by analogy; French listener to confirm) | pas de liaison après un nom de nombre devant « et » / « ou » (« trois et quatre », « deux ou trois ») | https://vitrinelinguistique.oqlf.gouv.qc.ca/23137/la-prononciation/prononciation-des-nombres/prononciation-de-six-et-dix<br>https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites |

## Corpus run, September 2026 – January 2027 (2026-12-09, commit b460817)

Evidence root `<EV>` = `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/linguistic/`:
`corpus-expectations.jsonl` (4,665 lines: media id, text, grade, file, role, markup origin, expectation,
fingerprint), `corpus-summary.json`, `SUMMARY.md` (every conflict and human-review item), `suspected-defects.json`,
`ipa-inventory.json`, `logs/corpus-3.log` + `corpus-3-exit.txt` (exit 0).

- 4,665 narration texts = 4,665 media ids (Sep 910, Oct 990, Nov 940, Dec 980, Jan 845; PS 1,540, MS 1,560,
  GS 1,565), 0 engine errors, planner mode; 17 texts use their reviewed narration markup (07-D set, 07-D.1
  candidates), all others `auto_markup(text)` = what the pipeline would request today.
- 69,568 rule hits; 73 of 88 rules fire on the corpus; 15 fire only in unit tests (no occurrence in these months:
  ordinals in digits, vingt, dix-sept…, fils, os, couvent, en fait, maths symbols, très + voyelle, plus + nom propre,
  yaourt-type onsets, real-sound / vowel-sound / IPA markup).

### Suspected existing defects: 186 conflicts in 142 media ids (`<EV>/suspected-defects.json`)

The synthesis request is outside every acceptable variant. Automated reference finding only: to be confirmed by
listening; nothing was re-rendered and no synthesis rule was changed (the owner decides a correction + re-render).

| group | n | example (media id) | requested → expected | rule · source |
|---|---|---|---|---|
| English reading by espeak-ng (ding, pull, coud) | 111 | MED2-NOV-V-MS-1105-2-PROMPT « ding » | [dɪŋ] → [diŋ]; « coud » [kaʊd] → [ku]; « pull » [pʊl] → [pyl] | LR-FOREIGN-PHONE · CNRTL coudre/pull, Wiktionnaire ding |
| liaison after a singular noun / adjective-as-noun / before « et » | 40 | MED2-P04-VOICE-MS-0910-1-PROMPT « grand et rond » (07-D.1 candidate, rendered) | [ɡʁɑ̃t‿e] → [ɡʁɑ̃ e]; « en haut et » [ot] → [o]; « l’ananas a » [lananaz] → [lanana(s)]; « le premier est » [pʁəmjeʁ] → [pʁəmje] | LR-LIAISON-FORBIDDEN-SINGULAR · OQLF interdites |
| number name + « et » (« trois et deux ») | 15 | MED2-DEC-V-MS-1217-1-POS | [tʁwaz‿e] → [tʁwa e]; « le un et » [œ̃n] → [œ̃] | LR-LIAISON-FORBIDDEN-NUMBER-NAME · OQLF six/dix (analogy, listener to confirm) |
| inversion without [t] (sert-il, court-elle, sent-il, vient-il, part-elle, sert-on) | 10 | MED2-P04-VOICE-GS-0910-A3-HELP « que sent-il » | [sɑ̃il] → [sɑ̃til] | LR-LIAISON-OBLIG-INVERSION · OQLF obligatoires |
| letter name forced on « A-t-il » / « A-t-elle » (auto_markup): the voice says only « a » | 4 (2 texts) | « Montre les chats un par un. A-t-il son poisson ? » | [a] → [atil] | LR-LETTER-NAME |
| obligatory liaison omitted (adjective + noun, numeral + letter) | 3 | MED2-P04-VOICE-PS-0916-A2-PROMPT « les nouveaux animaux »; « dernières images »; « deux o » | [nuvo] → [nuvoz] | LR-LIAISON-OBLIG-ADJECTIVE/-DETERMINER · OQLF; synthesis rule LIAISON-OPTIONAL-OMIT dropped it |
| syllable read in English / orthographically | 2 | MED2-NOV-V-MS-1111-1-POS « to, mate »; MED2-NOV-V-MS-1111-2-POS « Cui, llère » | [tu] → [to]; [lɛʁ] → [jɛʁ] | LR-SYLLABLE-ORAL |
| « tu as caché » read as the noun [as] | 1 | MED2-NOV-V-PS-1127-3-HELP | [as] → [a] | LR-HOMOGRAPH-AS · TLFi |

Two of them are in already rendered sets: MED2-P04-VOICE-MS-0910-1-PROMPT (07-D.1 candidate, « grand et rond ») and
MED2-DEC-V-GS-1230-1-RETRY (07-D set, « en haut et une jambe »). Possible synthesis corrections (NOT applied):
lexicon entries for ding/pull/coud/recoud; inversion -t- liaison; no liaison before « et » after a singular word or a
number name; no letter-name tag on « A- » of an inversion; keep obligatory liaison after preposed plural adjectives
(exclude them from LIAISON-OPTIONAL-OMIT); « tu as » = [a]. Each would change the voice request of the listed media
ids and needs the owner's go-ahead before re-rendering.

### Human review (31 forms, 1,108 occurrences; never errors)

- character names: Oka 429 (incl. d’Oka, qu’Oka), Sara 109, Nino 64, Malia 58 ([malja]/[malia]), Moïse 3, Lisa 1 —
  intended pronunciation not recorded anywhere;
- onomatopoeia and elongated spellings: ding, boum, tchic, claps, ouaf, bêê, cot-cot, miaou, cui-cui, tuiit, tuuut,
  piou-piou, chut, coucou, miam, oh, mêê…;
- syllables read by spelling vs oral syllable: « a, ro, soir » ([swaʁ] vs oral [zwaʁ]) ×3, « oi, seau » ×2,
  « pou, sin », « ma, man » (requested [man], English-like) — pedagogical choice for the educator.
- culturally relevant vocabulary found in the narration (okapi, manguier, mangue, tam-tam, maracas, pirogue,
  marmite, natte, bouillie, ananas, maïs): dictionary pronunciations, no uncertainty; no Lingala/Swahili/Tshiluba
  word and no DRC place name occurs in the narration of these months.

## Tests (2026-12-09)

| check | result | evidence (`<EV>/checks/`) |
|---|---|---|
| full audio-prep suite, toolbox container (`run-tests.sh p08-ling-2`) | exit 0: 134 tests OK, 10 skipped (the package tests, run below) | `tests-p08-ling-2.log`, `-exit.txt` |
| historical package tests (`run-tests-historical.sh p08-ling-2`) | exit 0: PackageB1Outputs 4/4, PackageC 6/6 | `tests-hist-p08-ling-2-{b1,c}.log`, `-exit.txt` |
| host pure tests (Python 3.9: test_p08_lingref, p07d1, p07d, text_numbers) | 68 tests OK, 15 skipped (voice) | `tests-host-pure.log`, `-exit.txt` |
| synthesis request signatures f7b27be vs this branch | 0 differences: 07-D 70/70, candidates 16/16, corpus 4,665/4,665; equal to 07-D.1 recorded values | `signatures/compare.json`, `compare-exit.txt`, `sigcmp.py` |

`test_p08_lingref` runs every positive and negative example of the 88 rules (rules-only on the host, with the
planner in the container), unit tests of phones / schwa / epenthesis / latent consonants / fingerprint / CLI, and
planner tests (first variant = request, optional and obligatory liaisons, forced-markup conflict, syllables).

Not verified: anything audible (no listening; the engine checks the REQUEST, not the audio); acoustic realisation of
liaisons/schwa by the voice; POS-dependent liaison classes are heuristic (unclassified contexts are treated as
optional so correct French is never rejected); the « number name + et » rule is by analogy; homograph contexts beyond
the listed words; no French-fluent or educator review of the rules.

## IPA inventory (phones of every expectation)

| phone | class | codepoints | description |
|---|---|---|---|
| i | vowel | U+0069 | oral, close front unrounded (lit) |
| e | vowel | U+0065 | oral, close-mid front (été) |
| ɛ | vowel | U+025B | oral, open-mid front (mère) |
| a | vowel | U+0061 | oral, open front (patte) |
| ɑ | vowel | U+0251 | oral, open back (pâte); merged with [a] for most speakers |
| ɔ | vowel | U+0254 | oral, open-mid back rounded (porte) |
| o | vowel | U+006F | oral, close-mid back rounded (eau) |
| u | vowel | U+0075 | oral, close back rounded (loup) |
| y | vowel | U+0079 | oral, close front rounded (lune) |
| ø | vowel | U+00F8 | oral, close-mid front rounded (deux) |
| œ | vowel | U+0153 | oral, open-mid front rounded (peur) |
| ə | vowel | U+0259 | schwa / e muet (le); often optional, see LR-SCHWA-* |
| ɛ̃ | vowel | U+025B U+0303 | nasal (vin) |
| ɑ̃ | vowel | U+0251 U+0303 | nasal (vent) |
| ɔ̃ | vowel | U+0254 U+0303 | nasal (bon) |
| œ̃ | vowel | U+0153 U+0303 | nasal (brun, un); merged with [ɛ̃] for many speakers |
| j | glide | U+006A | palatal glide (yeux, fille) |
| w | glide | U+0077 | labio-velar glide (oui, moi) |
| ɥ | glide | U+0265 | labio-palatal glide (huit, nuit) |
| p | consonant | U+0070 | voiceless bilabial stop |
| b | consonant | U+0062 | voiced bilabial stop |
| t | consonant | U+0074 | voiceless dental stop |
| d | consonant | U+0064 | voiced dental stop |
| k | consonant | U+006B | voiceless velar stop |
| ɡ | consonant | U+0261 | voiced velar stop (U+0261) |
| f | consonant | U+0066 | voiceless labiodental fricative |
| v | consonant | U+0076 | voiced labiodental fricative |
| s | consonant | U+0073 | voiceless alveolar fricative |
| z | consonant | U+007A | voiced alveolar fricative |
| ʃ | consonant | U+0283 | voiceless postalveolar fricative (chat) |
| ʒ | consonant | U+0292 | voiced postalveolar fricative (jour) |
| m | consonant | U+006D | bilabial nasal |
| n | consonant | U+006E | alveolar nasal |
| ɲ | consonant | U+0272 | palatal nasal (agneau); [nj] is an accepted realisation |
| ŋ | consonant | U+014B | velar nasal (loanwords: parking) |
| l | consonant | U+006C | alveolar lateral |
| ʁ | consonant | U+0281 | uvular fricative/approximant (French r) |

Phones observed in the corpus expectations (requested + variants), by frequency: a ʁ l t k i s ɛ d ɑ̃ p ə e m u n ɔ̃ o ɔ y v b j w ʃ z f ʒ ɡ ɛ̃ ɥ œ̃ ø œ ŋ ɲ; foreign phones only in the defective requests ɪ (104), ʊ (7). [ɑ] is in the inventory but no request uses it. Machine-readable: `python -m teka_audio.lingref inventory` (`<EV>/ipa-inventory.json`).
