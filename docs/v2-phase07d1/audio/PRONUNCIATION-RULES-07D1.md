# Pronunciation re-check 07-D.1: contextual rules

Rules `teka-rules/2026.12.09-d1` → **`teka-rules/2026.12.09-d1.1`** (`tools/audio-prep/config/pronunciation-rules.json`,
changelog entry). Lexicon unchanged (`teka-lexicon/2026.12.09-d1`): every change is a context rule, tokenizer or
markup change, none is a whole-word override. Code: `teka_audio/rules.py`, `numbers.py`, `text.py`, `markup.py`,
`plan.py`. Tests: `tools/audio-prep/tests/test_p07d1.py` (pure, host + container) plus the registry examples run by
`tests/test_p07d.py` (voice examples in the container).

## Probe (before → after), espeak-ng + plan in the toolbox

`<EV>/checks/liaison-probe.txt` (script `<EV>/checks/liaison.py`), same sentences with the HEAD 9751441 code and the new
code:

| Sentence | Before | After | Rule |
|---|---|---|---|
| Il n’en faut pas plus. | `pa plyː` (negation form) | `pa plˈys` | PLUS-PAS-COMPARATIVE (new) |
| Ils ne sont pas plus nombreux. | `ply` (PLUS-NEG) | `ply` (same form, right reason) | PLUS-PAS-COMPARATIVE |
| Quel nom commence par le son « s » ? | `ˈɛs` (letter name!) | recording slot `phoneme.s.sustained` | PHONEME-SLOT (auto markup) |
| Le 1er janvier. / La 2e case. | `œ̃n ˈe` / `dˈø ˈə` | `pʁəmjˈe` / `døzjˈɛm` | ORDINAL-DIGITS (new) |
| Dix mille étoiles. | `dˈis mˈil` | `dˈi mˈil` | NUM-CINQ-SIX-DIX-HUIT |
| Les enfants jouent ensemble. | `ʒwt ɑ̃sˈɑ̃bl` | `ʒˈu ɑ̃sˈɑ̃bl` | OU-FINAL-VOWEL (new) |
| Les roues tournent. / Tu joues | `ʁˈw` / `ʒw` | `ʁˈu` / `ʒˈu` | OU-FINAL-VOWEL |
| Je vois un chat, un chien, une poule et un coq. | no pause | enumeration pauses at the commas | PAUSE-POLICY |

Unchanged and now pinned by tests: « plus » before a vowel in liaison (`plyz`: « plus amusant », « n’est plus à »),
no liaison before a proper noun (« plus Awa »), group-final « plus » (`plˈys` davantage / `plyː` negation, « non plus »,
locutions), « plus de » never [plys] under negation, addition; six/dix before consonant / vowel / h aspiré / pause /
counting / « ou », dates (« le 6 décembre » [si], « le 6 avril » [siz]), « page 6 » [sis], « six cents » [sis] (usage
hesitates: not changed), ordinal words (« sixième ») never touched by the cardinal rule; « M, L, S et R »,
« un, deux, trois et quatre », non-lists (« Il pleut, et… », « Quand il pleut, Oka court, saute et rit »,
« des pommes et des bananes »). h aspiré / onze / huit liaisons are correct in espeak (probe).

## Changes and citations

- **PLUS-PAS-COMPARATIVE**: in « (ne…) pas plus », « plus » is davantage, not the negation « ne… plus ». OQLF:
  [ply] « lorsque plus fait partie de la locution de négation ne… plus »; davantage [plys] before a pause or stressed,
  [ply] before a consonant, [plyz] before a vowel. « pas plus de » kept [ply] (the owner’s [plys] for « plus de » was
  for an affirmative sentence; not generalised). Library sentences concerned: « Il en faut trois, pas plus. »,
  « pas plus, pas moins », « ne sont pas plus nombreux ».
- **PLUS-DE-QUANTITY**: explicit guard, never under « ne / n’ » (was implicit by rule order).
- **NUM six/dix + mille/million(s)/milliard(s)**: [si]/[di] (OQLF « Vingt-six mille billets » [vẽtsimil],
  « soixante-dix millions » [swasãtdimiljɔ̃]). « cent »: OQLF « l’usage hésite », left [sis]/[dis].
- **OU-FINAL-VOWEL** (synthesis/phonemizer fix): espeak-ng gives -oues/-ouent a final [w] without vowel. TLFi:
  (il) joue [ʒu], roue [ʀu]; plural -s and verbal -ent are silent. Library: « les enfants jouent ensemble », « Nino et
  Sara jouent au ballon », « roues », « joues ».
- **ORDINAL-DIGITS**: « 1er/1re/2e/2ème » are one number token read as the ordinal; « 1e » refused.
- **PHONEME-SLOT**: a single quoted « s » or « m » right after « le son » is the phoneme slot (owner decision
  PHONEME-NOT-LETTER); markup `{phoneme:s|s}` keeps the displayed spelling (strip = displayed text). Other letters
  after « son » (vowels the voice can say) are left to the author.
- **PAUSE-POLICY**: a parallel list of short determiner + noun groups after a verb without colon is an enumeration.

Sources read 2026-12-09: OQLF « plus »
(https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus),
OQLF « six et dix » (https://vitrinelinguistique.oqlf.gouv.qc.ca/23137/la-prononciation/prononciation-des-nombres/prononciation-de-six-et-dix),
TLFi « jouer » (https://www.cnrtl.fr/definition/jouer), TLFi « roue » (https://www.cnrtl.fr/definition/roue).

## Re-render decision: none

`<EV>/checks/signatures-old.json` (HEAD 9751441 `tools/audio-prep`) vs `signatures-new.json` (new rules), script
`<EV>/checks/sigdump.py`, toolbox container: 70/70 screens, **0 signature differences, 0 rule-label differences**
(receipt `signatures-compare-exit.txt`). The pure analysis (markup, phonemes, pauses, 3 grades) is also identical.
So no 07-D screen is affected, nothing is re-rendered, and the 07-D.1 page reuses every 07-D file. The package builder
refuses to build if the comparison is missing or shows a difference.

Rules are choices where marked « variation »; a qualified French listener and the owner decide (gate G5b open).
