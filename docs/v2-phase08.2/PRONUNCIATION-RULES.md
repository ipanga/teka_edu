# Pronunciation rules, Phase 08.2 (teka-rules/2026.12.10-p082.1 → p082.3)

Status: DRAFT (speech stream, self-review only). The synthesis rule registry is
`tools/audio-prep/config/pronunciation-rules.json`. It is checked by tests:
- every rule in code is registered with a justification and citations;
- every pure example is executed (`tests/test_p07d.py`).

The lingref reference engine (88 rules, `config/lingref/rules.json`, now `teka-lingref-rules/2026.12.10-p082.1`) is
unchanged in its rules. It was not duplicated. Synthesis rules that are new in p082.1 were derived from its suspected
defects (`evidence:phase08/linguistic/suspected-defects.json`, 186 items).

## 1. What changed in p082.1

| Rule | Change | Source | Tests |
|---|---|---|---|
| PLUS-DAVANTAGE-V (new) | « plus » before a vowel-initial word it does not modify (« il y en a plus en bas ») → [plys] (was [plyz] by PLUS-V) | OQLF « il y a plus »; owner 08 MS-0921-1-INTRO | registry examples; `test_p082.PlusContexts` |
| PLUS-LOCUTION-VAR | TEKA choice [ply] → **[plys]** for « en plus / de plus / au plus / sans plus ». Applies only when « plus » closes its group (`locution_closes_group`): « de plus grands sauts », « au plus long » are comparatives [ply] | OQLF « on peut aussi » [ply]; TLFi variation; owner 08 MS-0921-2-INTRO | registry examples |
| PLUS-NEG / PLUS-DE-QUANTITY | « ne… pas … le plus de » is not the negation « ne… plus » (`negation_is_ne_plus`: the nearest of « pas » / « ne » decides) | OQLF | registry PLUS-LE-DE example 3 |
| T-INVERSION (new, assert-and-fix) | verb in -t/-d + il/elle/on: [t] junction (« court-elle » [kuʁtɛl], « sert-il », « sent-il ») | OQLF obligatory liaisons; lingref LR-LIAISON-OBLIG-INVERSION | container test `test_inversion_t_and_lexicon` |
| HOMOGRAPH-TOUS / -SENS / -EST / -FILS (new, assert-and-fix) | tous [tu] before a determiner, [tus] at a pause; sens [sɑ̃] after je/tu, [sɑ̃s] after a determiner/number; « l'est » [ɛst]; « fils de laine » [fil] | TLFi (cnrtl tout, sens, sentir, est, fils, fil) | registry examples |
| LIAISON-BEFORE-ET (new, last in order) | drop a liaison consonant before « et » in every text (the p08.1 scoped rule is kept and runs first) | OQLF excluded/optional liaisons; lingref LR-LIAISON-FORBIDDEN-SINGULAR / -NUMBER-NAME | container test `test_before_et_liaison_dropped`; request diff |
| LEX-WORD (lexicon teka-lexicon/2026.12.10-p082.1) | ding [diŋ], pull [pyl], coud [ku], coud-on [kutɔ̃]: espeak-ng used English vowels (ɪ ʊ aʊ) | lingref LR-FOREIGN-PHONE; TLFi pull, coudre | container test |

**PLUS-ANTIHISS-REGEN (planner option `antihiss_ply`, regeneration only, OFF by default).**
- **What it does.** In selectively regenerated items, every [ply] request is written `plyː`. The phonemes are the
  same; only the vowel is lengthened.
- **Why.** The siwis voice adds [s]-like frication to a bare [ply]:
  - phrase-finally: 70–265 ms (07-B.1; verifier risk set 1; challenge probe);
  - in some mid-phrase contexts: « le plus petit », 60–70 ms inside the aligned [y], 3 of 3 seeds.
- **Measured** (`evidence:phase082/speech/midply/midply.json`, 99 renders, DSP only):
  - `plyː`: 0 frication in 33 mid-phrase and all phrase-final renders; /y/ median 58 ms vs 46 ms for bare [ply];
  - `plˌy`: also 0 frication, but /y/ shortened to 23 ms, so it was not chosen.
- **Why not a global rule.** Making it global would change 125 stored items' requests, 1 of them in the 07-D set.
  Each use is recorded per occurrence in the plan and the provenance.

**Phrase-final words ending in a vowel.** No spurious sibilant tail was found on 163 phrase ends in the attempt-1
renders (`probe/final_vowel_hiss.py`). Words whose expected form ends in a consonant are not checked, because
« dix » phrase-final [dis] is correct.

**Decision kind « ensure » (assert-and-fix).** espeak-ng's in-context form is kept when its phonemes already equal the
expected ones, and replaced only when they differ. A correct request is therefore never rewritten. The request diff
shows this: the HOMOGRAPH rules changed 0 requests in the corpus.

**Lingref fix (fresh review of 08.1, round 2).** The « no [ʁ] liaison variant after an -er verb form » exclusion is now
decided at engine level from the word form (`engine._no_liaison_variant`), no longer from the label only.
- « avancer un », labelled LR-LIAISON-UNCLASSIFIED, no longer accepts [avɑ̃seʁ].
- The obligatory prenominal adjective class (« premier enfant ») keeps its [ʁ].
- Test `test_p082.LingrefNoRVariantAfterErVerb` runs without the voice (phonemizer stub).

## 2. « plus »: policy per context class

`config/plus-policy.json` (classifier `teka_audio/plusctx.py`). The synthesis rule of each class is checked against the
policy for every corpus occurrence: 0 mismatch (PLUS-INVENTORY.md). The details per class, with OQLF / TLFi wording
and owner decisions, are in the policy file.

| Class | Form | Status |
|---|---|---|
| addition (« deux plus trois ») | [plys] | standard |
| negation ne… plus | [ply]; [plyz] before a vowel; written plyː group-final (anti-[s] artefact) | standard |
| pas plus (comparative) | [plys] at a pause, [ply] before a consonant, [plyz] before a vowel | standard |
| non plus, ni plus ni moins, 2nd plus of de plus en plus | [ply] | standard |
| 1st plus of de plus en plus, plus ou moins, qui plus est | [plyz] | standard |
| before a proper noun | [ply] | standard |
| plus de / plus d' (quantity, not negated) | [plys] | variation: TEKA choice (owner) |
| le plus de | [plys] | variation: TEKA choice (owner) |
| plus que / plus qu' | [plys] | variation: TEKA choice (owner) |
| en plus, de plus, au plus, sans plus (closing the group) | [plys] | variation: TEKA choice (owner 08) |
| davantage before a pause / « le plus » at a pause | [plys] | standard |
| davantage before an unmodified vowel-initial word | [plys] | standard (new) |
| comparative before a vowel-initial adjective/adverb | [plyz] | standard |
| comparative before a consonant | [ply] | standard |

Sources fetched on 2026-12-10:
- **OQLF.** « Prononciation de plus »:
  https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus
  - [ply] « on peut aussi » for au plus, bien plus, d'autant plus, de plus, en plus, plus de, en plus de, rien de plus,
    sans plus, tant et plus, tout au plus;
  - [plys] for davantage at a pause, in accented position, and in « il y a plus »;
  - « parfois » [plys] in plus que.
- **CNRTL/TLFi « plus ».** Prononciation et orthographe: Barbeau-Rodhe, Warnier, Robert, Larousse and Martinet-Walter on
  [ply]/[plys] variation.
- **Académie française.** The page that was fetched was another entry. The Académie is **not** cited for « plus »; the
  lingref citations remain.

## 3. Rules and limits covered by the request

| Topic | Where it is handled | 08.2 status |
|---|---|---|
| tous, fils, est, sens | HOMOGRAPH-* (synthesis) + lingref LR-HOMOGRAPH-* (reference) | new synthesis rules; ambiguous « fils » goes to human review |
| numbers, ordinals, maths | NUM-CINQ-SIX-DIX-HUIT, ORDINAL-DIGITS, PLUS-ADD; lingref LR-NUM-*, LR-MATH-* | unchanged; PLUS-ADD in the challenge set |
| liaisons: obligatory / optional / forbidden | T-INVERSION (obligatory), LIAISON-OPTIONAL-OMIT, LIAISON-TU-VERB, LIAISON-FORBIDDEN-SCOPED (kept), LIAISON-BEFORE-ET (new), LIAISON-OPTIONAL-MADE-SCOPED (p082.3, one media) | 2 lingref obligatory-adjective items (« nouveaux », « dernières ») not changed: they need a liaison **added**, which an « ensure » rule can do only with a verified form; left to human review |
| glides, final consonants | OU-FINAL-VOWEL, STOP-HOLD, FRIC-HOLD-Z, NUM cinq [k] held | unchanged |
| letter names vs phonemes | `{lettre:S}` → [ɛs] (LETTER-NAME, micro pause); `{phoneme:s}` → recording slot. Letter « S » is never a sustained /s/ | unchanged; registry examples |
| nasals | espeak-ng + lingref expectations; HIATUS-NASAL-JOIN | unchanged |
| abbreviations, punctuation | ORDINAL-DIGITS, pause policy (ellipsis split, colon) | unchanged |
| loanwords | LEX-WORD (pull, ding, coud) | new entries |
| animal sounds, isolated phonemes | `{son:}` / `{phoneme:}` slots, never synthesized imitations passed as real | unchanged |

## 4. Request diff p08.1 → p082.1

See AUDIO-CORRECTION-REPORT.md §3. The diff runs over all 4,726 batch items. Requests change only for items carrying
an intended correction, and for **0** items of the 07-D set and **0** of the 07-D.1 candidates.

## 5. p082.3: LIAISON-OPTIONAL-MADE-SCOPED (coordinator decision 2026-12-10)

- **Rule.** The optional liaison « mais‿ils » [mɛzil] (OQLF optional contexts) is **made**. It applies only at the
  boundaries pinned by media id in `tools/audio-prep/config/liaison-optional-made-scope.json`. Today that is one
  boundary: MED2-NOV-V-MS-1103-2-INTRO, « mais » → « ils », consonant [z].
- **Default unchanged.** Everywhere else the TEKA default LIAISON-OPTIONAL-OMIT applies.
- **Why.** With the omitted form « mɛ il » (hiatus), the voice swallowed « ils » on both p082.2 seeds
  (`phase082/speech/regen` @2/@3, AUTO_FAIL word_missing).
- **Mechanism.** Decision kind `make_liaison`:
  - espeak-ng's in-context liaison consonant is kept when present, and added when absent;
  - any other in-context form is refused, with an error.
  - The rule is placed before LIAISON-OPTIONAL-OMIT so that it takes precedence there.
- **Routing.** It counts as a liaison rule, so a candidate it touches goes to focused human review (regen_decide.py).
- **Registry and tests.**
  - `pronunciation-rules.json` is now `teka-rules/2026.12.10-p082.3`, with a changelog entry and an example that needs
    the voice.
  - `tests/test_p082.py` ScopedOptionalLiaison: the listed media gives mɛz, another media gives mɛ, and the scope file is
    pinned.
- **Request diff over all 4,726 batch texts** (p082.2 → p082.3), in `phase082/speech/request-diff/`:
  - files: `summary-p082c-vs-p082d.json`, `exit-p082d.txt`, `head-p082d.txt` = 4d9d63a;
  - **exactly 1** request changed: MED2-NOV-V-MS-1103-2-INTRO@1, signature −LIAISON-OPTIONAL-OMIT
    +LIAISON-OPTIONAL-MADE-SCOPED;
  - **0** in the 07-D set and **0** in the 07-D.1 candidates; 0 errors.
