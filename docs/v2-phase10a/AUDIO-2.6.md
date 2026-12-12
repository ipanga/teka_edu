# Phase 10-A AUDIO: policy 2.6 (TD-86), credible transcriber substitutions block (2026-12-12)

Author: Claude Code (AUDIO workstream, branch `claude/v2-p10b-audio`). Self-review, plus ONE fresh-context review of
the 2.6.0 diff (§6). Nothing was published, installed in production, signed or activated. No owner key was used.
Nobody listened to any audio: the transcriber (whisper large-v3-turbo, no prompt) and the phone check (WavLM French CTC)
are the only judges.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content-r2/` (below `R2/`).

## 1. The defect (TD-86)

MS-0914-2-INTRO (attempts c2 D1–D3): the transcriber heard « chaussées » for « chaussettes » on every attempt, and the
phone check deleted the /t/. The verifier emitted no word finding, so the owner's general approval would have accepted
the file. Policy 2.5 never read the transcriber's text itself.

## 2. The rule (policy 2.6.5, `tools/audio-qa/teka_audio_qa/asrdiv.py`)

The transcriber's text (`asrText`) is aligned with the script words (`textnorm.words`, difflib). Each divergent span is
then judged against a pronunciation lexicon: espeak-ng 1.52.0, one isolated-word IPA per word, built in the offline
toolbox by `tools/audio-qa/scripts/asr_phones_10a.py`. A word missing from the lexicon is never a homophone, so the
check fails closed.

**Credible defects.** These block: the file is regenerated, then excluded. The owner general approval never covers
them.

| Class | Meaning | Code |
| --- | --- | --- |
| number | A number, counting or quantity word of the script is not heard as itself. Or a cardinal is heard where the script has none. Since 2.6.5 that blocks even when it is a homophone (« dis » heard « dix », « sans » heard « cent »). Owner rule 2026-12-12: numbers always block. | `defect:asr_number` |
| substitution | Another real word: a different pronunciation and not the same word inflected (chaussettes→chaussées, il→elle, dans→gants, où court→au cours, compte→contre). | `defect:asr_word_substitution` |
| missing | Any of these was dropped: a word whose deletion the phone check corroborates with a deleted consonant or glide; a negation; two or more content words together; a content word made only of vowels. | `defect:asr_word_missing` |
| transcript_lost | The transcript is empty, or a script of 3 or more words shares no word with it (silence, truncation, hallucinated caption). | `defect:asr_word_missing` |
| extra_meaning | The transcriber heard an extra negation. | `defect:asr_word_substitution` |

**Recognition uncertainty.** These are notes (`asr_uncertain:<class>`) and never block:

| Class | When it applies |
| --- | --- |
| homophone | The pronunciations are equal after the policy's cosmetic classes. Those classes are: e/ɛ, o/ɔ, ø/œ, a/ɑ, ɛ̃/œ̃; schwa; a doubled sound; and ONE extra final /s z/ heard by the transcriber, which is the voice's documented parasitic sibilant. A script /s/ that is not heard never counts. Since 2.6.4, the extra /s z/ never joins a pair listed in `DISTINCT_LEMMAS` (dans/danse, seau/sauce, chaud/chose, pied/pièce…). Examples: seau/sceau, balai/ballet, « tasses que »/« tasks ». |
| inflection | The stems agree AND either the pronunciations agree, or the heard side has one extra final consonant or glide. Since 2.6.3 the longer heard form must also be a REGULAR inflection: the heard spelling is the script word + « e » / « es » (petit/petite, grand/grandes) or the y/i variant (essaie/essaye). A pair in `DISTINCT_LEMMAS` (port/porte, pot/pote, rat/rate, sort/sorte, vers/verse, plus the Sept–Jan pairs cas/case, coup/coupe, dans/danse, cours/course, suit/suite, saut/saute, chut/chute, goût/goûte, récit/récite, vis/vise, agit/agite, chant/chante, plat/plate, point/pointe, rang/range, plant/plante, …; the « -es » plural also matches) is never an inflection. un/une as an article is still accepted. |
| name | The span holds an approved name (Oka, Sara…). Since 2.6.4, the other words must be heard IN ORDER in the transcriber's sounds. Every extra heard sound must sit where a name that was NOT heard exactly, a sound form or a clitic explains it. A name heard exactly consumes its own sounds and explains nothing more. A word merged into a neighbour (« Sara a » heard « Sarah ») or an article/preposition the phone check found intact is kept, but explains no extra sound. When numbers were removed from the span (paired mode), each heard word must be the script word: equal, a homophone or an inflection. A span of names only stays a note. A name never clears a pronoun or a meaning word. |
| sound_form | Onomatopoeia, standalone letters, or syllable lists. A comma-separated list counts as a syllable list only if it has a fragment of at most 2 letters. |
| elision, merge, drop_phones_present, vowel_word_drop, extra | The other uncertainty classes. vowel_word_drop covers only function words (à, a, en, on, ou, et…). |
| owner_counting_confusion | « un » heard as « an » or « en », or « deux » heard as « de », but only when the owner counting decision covers this file's own number finding. Each covered finding covers one confusion. |
| number_heard_as_itself | The number was heard as itself. This includes « dix perles » heard « dit perle » (dix before a consonant is [di]), but since 2.6.3 only when, in the ORIGINAL text, the cardinal is followed by spaces and then the consonant word. No punctuation may come between them (« dix. Merci », « cinq, six ») and no hyphenated compound (« dix-neuf », « dix-sept »). Once the numbers are judged and removed from a span, the other words are judged POSITION BY POSITION (2.6.3), never as one joined sound string. |

**Integration** (`autoaccept.py`; `POLICY_VERSION` `teka-audio-acceptance/2.6.3`):
- The rule runs after the 2.4/2.5 counting rule.
- Credible codes join the defects. They are never in `UNCORROBORATED_RESOLVABLE`.
- A played HUMAN_ACCEPTED keeps precedence; the finding stays as `automated:`.
- Evidence with `asrText: null` gives `evidence:asr_missing`, which is not eligible.
- `acceptance_state_09a1.py` now requires `--asr-phones`. Its hash goes into `buildInputs.asrPhones`.

**Process rule (2.6.4, every new month, before that month's audio is accepted).** Re-run the DISTINCT_LEMMAS corpus scan on that month's script lexicon:
- command: `python3 -I tools/audio-qa/scripts/distinct_lemma_scan.py <asr-phones.json> [--json out.json]`;
- it lists the « X / Xe(s) » pairs (inflection route) and the pairs that differ by one final /s z/ (parasitic-sibilant route) that the policy would treat as the same word;
- every `UNLISTED` pair needs a decision: add it to `DISTINCT_LEMMAS` when the two are different words (loup/loupe, tant/tante), leave it when it is the same word inflected (grand/grande, fini/finissent);
- never list a cardinal (si/six, dis/dix), because the number rule owns those with the pre-consonant short form;
- the decision is a lexical QA decision, not a pedagogical approval.

Sept–Jan scan (lexicon4, 1,942 words) is at `R2/analysis/distinct-lemma-scan-264.json`:
- 206 pairs in total, 143 listed;
- 63 left unlisted as inflections or as transcriber fragments (tomat/tomate, écout/écoute).

**Release floors:**
- `audio_acceptance_gate.py --min-policy 2.6` refuses a lower state.
- The builder has a new flag, `cli.ts build-pilot --min-audio-policy 2.6`. It refuses with `audio_policy_below_floor`, and the Sept-rest package uses it.

Tests:
- `tools/audio-qa/tests/test_asr_divergence_10a.py`: real Phase 10-A cases, homophone and name regressions, one regression test per review finding, the short-cardinal tests, and `Review262` (every reproducer of the second review, §6.1; all 3 tests fail on 2.6.2 and pass on 2.6.3);
- audio-qa suite: 282 OK (2 skipped), including `Review263` (2.6.4 reproducers, Sept–Jan cases and the scan helper);
- gate tests: 47 OK;
- builder unit test `tests/unit/v2-p09a2-pilot-subset-builder.test.ts`: 12/12.

Commits (2.6.5): 81860c14, c195d0d2, f7251777. Earlier commits: dc8a9722, a450bed1 (2.6.0), f75b7296 (2.6.1), bf979af6 (2.6.2), 8f9c2f20 (CLI flag), 34fcd01e + f4371796 (2.6.3), 079d6f50 + fb6809b7 + 603e4d3a + 4cbeeee7 (2.6.4).

## 3. Measurement and limits (honest)

Owner-played labels, on the same evidence:
- 2.6.0 and 2.6.1: 7 of 79 heard-accepted files have a credible span (8.9 %); 3 of 51 owner-refused files have one (5.9 %);
- 2.6.2: 6 of 79 (7.6 %) and 3 of 51 (5.9 %).

**The transcriber rule is not a discriminating detector of what the owner refuses.** Most refusals are prosody or
pronunciation and give no word change. It is a meaning-error net: it catches a different real word, a number, or a
lost word, which is the class TD-86 names.

Its effect on the frozen Sept–Jan state (freeze-p10a-1 inputs, same bytes):
- 171 shipping files lose eligibility (September 22, October 34, November 36, December 41, January 39);
- shipping codes: 197 substitution, 39 number, 2 missing;
- slot-level eligible lessons drop from 178 to 115 (September 48→43, October 39→22, November 31→16, December 34→17, January 26→17).

Monthly packages after September therefore need correction rounds before release. This is not done here.

Known residual false-block classes:
- a liaison consonant that is written but absent from the isolated-word lexicon, e.g. « coud-on » [kudɔ̃] heard « coudons »;
- inflection where the script consonant is dropped. This blocks by design (« agite » heard « agit » is agir vs agiter).

Known residual false-acceptance class:
- a single dropped content word with no phone deletion stays `drop_phones_present`. Basis: the phone check caught 27 of 28 injected drops (policy 1.1).

## 4. The 47 residual divergences of the Sept-rest package (policy 2.6.2)

Source: `R2/analysis/final/recheck-26.json`; a table is in `R2/analysis/residual47-table.md`. Result: **6 credible, 41
uncertainty.**

| File | 2.5 → 2.6.2 | Credible span | Outcome |
| --- | --- | --- | --- |
| MS-0917-1-PROMPT@4 | OWNER_POLICY → HUMAN_REVIEW | dans → gants | corrected: @9 (r3 P2 a2) |
| MS-0922-3-HELP@1 | AUTO → REGEN | où court → au cours | corrected: @2 (r1 Q a1) |
| MS-0924-1-RETRY@1 | AUTO → REGEN | case (au-dessus d'Oka) → CAO (de Sudoka) | corrected: @2 (r3 T a1) |
| GS-0928-A2-POS@2 | AUTO → REGEN | il → elle (quoted target word) | 6 attempts (r1, r5) failed: 2026-09-28-GS excluded |
| MS-0928-3-HELP@1 | AUTO → REGEN | compte → contre / « quant à » | 6 attempts (r1, r5) failed: 2026-09-28-MS excluded |
| MS-0921-2-HELP@1 | HUMAN_ACCEPTED (played) | mangues → manques | kept: a genuine human accept keeps precedence (reported) |

The 41 uncertainty files, by first span class:
- 18 homophones (seau/sceau, balai/ballet, sourit/souris, mets/mais, coud/cou, savonnées/savonnés, « tasses que »/tasks, puis/puits, racontée/raconté, mangues/mangue, dort/« d'or », bâille/baille, ils/il);
- 14 names (Oka 13, Sara/Sarah);
- 4 drop_phones_present (« exemple » ×3, « où »);
- 2 sound forms (cui-cui, mêê);
- 2 vowel_word_drop (en, à; plus « on » inside a name span);
- 1 inflection (essaie/essaye).

## 5. The 24 published pilot lessons under 2.6.2 (report only, NOT changed)

21 of 24 stay audio-eligible. Credible findings:

| Lesson | File | State 2.6.2 | Span |
| --- | --- | --- | --- |
| 2026-09-01-PS | PS-0901-A3-POS@1 | REGENERATION_REQUIRED | « Rond ! » → « oron » |
| 2026-09-10-GS | GS-0910-A1-POS@1 | HUMAN_REVIEW_REQUIRED | agite → agit (2.6.2 one-direction inflection) |
| 2026-09-11-MS | MS-0911-3-INTRO@1 | REGENERATION_REQUIRED | savonner → « sa venée » |
| 2026-09-03-GS | COMPARE-2-HELP@1, COMPARE-3-HELP@1 | HUMAN_ACCEPTED (played) | compte → contre; un → an |
| 2026-09-04-GS | GS-0904-A3-INTRO@1 | HUMAN_ACCEPTED (played) | phrase → frare |
| 2026-09-08-GS | GS-0908-A3-INTRO@3 | HUMAN_ACCEPTED (played) | à ranger → rangées |

Any correction of a published lesson is a later, versioned, content-only correction under the owner's rule. Nothing was
changed here.

## 6. Independent review (one fresh-context agent, given the 2.6.0 diff only)

The review confirmed 7 problems and suspected 2. All were fixed in 2.6.1:

| # | Finding (reproduced by the reviewer) | Fix |
| --- | --- | --- |
| 1 | A name in a span cleared every other word (« Oka, il dort » heard « Au cas, elle dort »). | Other words must be heard inside, merge, or be intact articles/clitics. |
| 2 | An empty transcript passed; dropped content words passed. | transcript_lost; 2+ content words dropped together block. |
| 3 | same_lemma joined different words (chaussons/chaussées, crayons/craie, content/conte). | Pronunciations must agree too. |
| 4 | The final /s/ allowance worked in both directions (danse/dent, os/eau). | It now counts only when the transcriber hears the extra /s/. |
| 5 | A dropped negation passed (« Ne touche pas le feu »). | A dropped negation is credible. |
| 6 | A list of short words was treated as syllables (« Rouge, vert, bleu »). | The list needs a fragment of at most 2 letters. |
| 7 | `--min-policy` had no caller. | Builder `--min-audio-policy`, used by the package. |
| 8 (suspected) | Content vowel words were treated as vowel drops; glides were not consonants. | vowel_word_drop covers function words only; glides count. |
| 9 (suspected) | Owner counting cover applied to the whole file. | One confusion per covered finding. |

### 6.1 Second fresh-context review (2.6.1 → 2.6.2, f75b7296..bf979af6), fixed in 2.6.3

The coordinator ran this review in a separate session; this workstream did not run it. It found three false-acceptance paths, and each reproducer is now a regression test (`Review262`):

| # | Finding | Accepted wrongly under 2.6.2 | Fix (2.6.3) |
| --- | --- | --- | --- |
| MAJOR 1 | After the script numbers were removed, the whole-span homophone ran on the joined remainder, so a sound missing before the number and a sound added after it cancelled out. | « La porte dix roues » → « La port dit trous »; « La chatte compte eau » → « La chat comptent tôt » | Once anything is removed, the span is judged position by position: no joined-span homophone, and names compare against the paired heard word only. |
| MINOR 2 | The short cardinal looked at the next script word after punctuation and hyphens had been dropped. | « dix. Merci », « neuf, dix, puis », « cinq, six », « dix-neuf », « dix-sept » | In the original text the cardinal must be followed by spaces only and then that word. |
| MAJOR 3 | A heard form one consonant longer was taken as an inflection even when it is another word. | port→porte, rat→rate, pot→pote, sort→sorte | Only the regular « +e / +es » spelling (or y/i) counts, and never a `DISTINCT_LEMMAS` pair. The list was seeded with the review's pairs plus the 17 shape-matching pairs found by scanning the Sept–Jan lexicon (1,942 script words). |

**Status changes 2.6.3 versus 2.6.2** (same inputs, same lexicon):
- Sept–Jan shipping state (`R2/freeze-p10a-2` vs `R2/freeze-p10a-3`, 5,515 files): **0 files change state or eligibility**.
  - 3 files change only a note (`asr_uncertain:homophone` → `asr_uncertain:inflection`) and remain eligible.
- Trial state with every candidate (`trial-r2c` vs `trial-r2d-state`, 5,605 files): 0 changes.
- 24 published pilot lessons (`R2/analysis/final-263/recheck-26.json`, report only, nothing changed): identical to 2.6.2. 21/24 are eligible, and the same three are excluded (09-01-PS, 09-10-GS, 09-11-MS). The 47 residual are still 6 credible / 41 uncertain.
- So 2.6.3 closes the reproduced paths without blocking anything more in the current corpus. In the corpus, the only heard-longer inflection pairs are grand/grande, haut/haute, essaie/essaye (still accepted) and dis/dix (already blocked).

The coordinator's independent re-check of 2.6.3 confirmed that these three fixes hold, with no regression.

### 6.2 Re-check of 2.6.3: two older weaknesses, fixed in 2.6.4

| Finding | Accepted wrongly (2.6.1–2.6.3) | Fix (2.6.4) |
| --- | --- | --- |
| MAJOR (older): in the name step, a neighbour word whose sounds were merely CONTAINED in the heard sounds was cleared. | « Il voit Oka et roues ici » → « …O caisse trous… »; « …Oka et dix roues… » → « …O caisse dit trous… » | In paired mode the heard word must be the script word. Otherwise the words are matched in order, and extra sounds must be explained by a name not heard exactly, a sound form or a clitic (rule table above). |
| MINOR (older): `DISTINCT_LEMMAS` pairs differing by a final /s z/ never took effect, because the parasitic-sibilant homophone ran first. | dans→danse, cas→case, bris→brise, vers→verse, vis→vise, dos→dose, bas→base | The parasitic-/s z/ allowance consults `DISTINCT_LEMMAS` (plural and « -ent » forms included). Unlisted words keep it. |

The list grew with the Sept–Jan scan (process rule, §2): 87 parasitic-route pairs, plus bris/brise, loup/loupe and tant/tante.

**Status changes 2.6.4 versus 2.6.3** (same inputs and lexicon; `R2/freeze-p10a-3` vs `R2/freeze-p10a-4`, 5,515 files): **4 files go AUTO_ACCEPTED → REGENERATION_REQUIRED, all outside September and none in the pilot.**

| File | Text → heard | Judgement |
| --- | --- | --- |
| MED2-NOV-V-PS-1120-1-POS@1 (2026-11-20-PS) | « le seau » → « la sauce » | true block (listed pair) |
| MED2-NOV-V-MS-1110-1-PROMPT@1 (2026-11-10-MS) | « Oka en ajoute » → « au cas on ajoute » | true block (en → on changes the subject) |
| MED2-OCT-V-MS-1028-1-INTRO@1 (2026-10-28-MS) | « Oka a trouvé » → « au cas de trouver » | probable block (extra [də], a different verb form) |
| MED2-DEC-V-MS-1222-2-POS@1 (2026-12-22-MS) | « Malia est avec » → « Maliaï avec » | possible false block (« est » heard as [i]); the conservative side |

- Lessons: Sept–Jan eligible goes 115 → 113. 2026-11-10-MS and 2026-11-20-PS go eligible → regen_or_blocked; 2026-10-28-MS goes exception_to_resolve → regen_or_blocked.
- The trial state with every candidate shows the same 4 changes out of 5,605 files.
- The September gate is identical (47/66), and the choice is identical (`R2/choice4`).
- 24 pilot lessons (`R2/analysis/final-264/recheck-26.json`, report only): identical to 2.6.3, 21/24 eligible. The 47 residual are still 6 credible / 41 uncertain.

Two intermediate 2.6.4 builds are kept as `*.superseded-079d6f50` and `*.superseded-fb6809b7`. The first gave 6 flips, including 4 false blocks of « Sara a » heard « Sarah ». The second still let « au cas de trouver » through. The run at 603e4d3a crashed on a names-only span (`*.failed-603e4d3a`). That crash is fixed by 4cbeeee7 and covered by a regression test.

**Not independently reviewed:** the 2.6.4 fixes and the list additions. The list still depends on the monthly scan (§2 process rule).

The coordinator's independent re-check of 2.6.4 found no regression.

### 6.3 Re-check of 2.6.4: gaps present since 2.6.1, fixed in 2.6.5 (final time-boxed round)

| Finding | Accepted wrongly (2.6.1–2.6.4) | Fix (2.6.5) |
| --- | --- | --- |
| MAJOR A: a mis-heard name, clitic or sound form let any longer next word through. | « Moïse rit » → « moi prit »; « Moïse lit » → « moi élit »; « Sara l'aime » → « Sarah crème »; « le T roule » → « le thé proule »; « le son R range » → « air dérange » | Extra heard sounds must be a subsequence of a name's own sounds (in order), counting its documented transcription « aucun » for Oka. An unheard sound form allows as many sounds as it has (isolated syllables have unreliable pronunciations). A letter recorded as a bare consonant (« t » [t]) allows its letter-name vowel only. Heard exactly, a name or clitic explains nothing more. |
| MAJOR B: a heard negation inside a name span was accepted. | « Viens, Oka » → « Viens pas, au cas »; « à Moïse viens » → « à moi pas viens » | Before the name step, a heard NEGATIONS word absent from the script span makes the span credible. Two exceptions: the heard word adds no sound to the script span (« Oka a un » → « aucun »), or it is the documented transcription of an approved name in the span (« Oka » → « aucun », one per Oka). |
| MINOR (owner rule): a cardinal heard where the script has none passed as a homophone. | « Je dis bonjour » → « Je dix bonjour »; « Si tu veux » → « Six tu veux » | A heard cardinal at a non-number script position blocks. The number rule's own short form for a SCRIPT number still passes (« dix perles » → « dit perle »). Cardinals stay out of `DISTINCT_LEMMAS`. |
| MINOR: list hygiene | sent/sens is the same verb; « ence » and « cess » are not words | Removed. |

**The aucun/Oka exception is an agent decision, recorded for the coordinator.** Applied literally, MAJOR B blocked 21 files where « Oka » was transcribed « aucun ». That includes the package lessons 09-15-GS, 09-17-MS and 09-21-PS. The policy has called this name noise since 2.6.1 (the voice reads « Oka »). The exception covers only aucun/aucune for Oka; an inserted « pas » still blocks (regression test).

**Status changes 2.6.5 versus 2.6.4** (same inputs; `R2/freeze-p10a-4` vs `R2/freeze-p10a-5`, 5,515 files): **6 files** become REGENERATION_REQUIRED.

| File | Lesson | Text → heard | Cause |
| --- | --- | --- | --- |
| GS-0915-A2-HELP@1 | **2026-09-15-GS (package)** | « Dis les jours » → « dix les jours » | owner number rule |
| MED2-NOV-V-GS-1118-1-HELP@4 | 2026-11-18-GS | « Dis les nombres » → « dix » | owner number rule |
| MED2-JAN-V-GS-0108-1-HELP@1 | 2027-01-08-GS | « Dis « boule » » → « dix boules » | owner number rule |
| MED2-OCT-V-GS-1013-3-RETRY@1 | 2026-10-13-GS | « sans cinq » → « cent cinq » | owner number rule |
| MED2-OCT-V-MS-1002-2-INTRO@1 | 2026-10-02-MS | « Oka pose / range » → « ouk appose / arrange » | extra heard sounds (MAJOR A) |
| MED2-DEC-V-PS-1201-2-INTRO@1 | 2026-12-01-PS | « Oka remplit » → « eau qui a rempli » | extra heard sounds (MAJOR A); possibly a false block |

- The trial state shows the same 6 changes.
- 24 pilot lessons (`R2/analysis/final-265/recheck-26.json`, report only): no state change, still 21/24 eligible. 09-01-PS (already blocked) has one more credible span.
- The 47 residual: no state change (6 credible).
- Superseded intermediate builds: `*.superseded-81860c14` (32 flips, literal MAJOR B) and `*.superseded-c195d0d2` (12 flips, before the alias and sound-form bounds).

**09-15-GS leaves the package.** « Dis » before a consonant is said [di], so a new render of the same text would most likely be heard « dix » again. Rewording it is a pedagogical decision, not an agent's (`NEXT-PACKAGE.md` §0.1).

**Scan of the r4 package's accepted audio** (`R2/analysis/r4-package-name-number-spans-265.json`): 23 name, sound-form or number spans across 385 audio files.
- 1 is now blocked: the 09-15-GS « dis »/« dix » above.
- 1 is a short-cardinal note (09-23-GS « dix » → « dit », a script number before a consonant).
- 2 are sound-form notes (« cui cui » → « cuit cuit », « mêê » → « mai »).
- 19 are name notes. Two of them leave a residual worth recording: names-only spans in which the transcriber also heard a pronoun (MS-0917-1-PROMPT@9 « Oka » → « il qu un », PS-0917-A2-RETRY@2 « Oka » → « il au cas »). A names-only span has no other script word to blame, so it stays a note. This is recorded as TD-96.

**Not independently reviewed:** the 2.6.5 fixes, the aucun/Oka exception and the sound-form count bound.

## 7. Corrections (local Piper pipeline, new versions only)

The pipeline is `R2/audio/run-round.sh`, the same as for the c1–c3 rounds:
- task3 plan/render with `{ipa:…}` and `{pause:…}` markup;
- 08.1 checker, plus pipeline, task5 decide;
- variations a1/a2/a3 (seed offset 303, 404, 505);
- heavy lock;
- receipts `R2/audio/r*/round-*.exit` and per-attempt `step.exit`.

Six rounds ran, three attempts per unit: r1 (TD-86 units), r2 (September recovery of exhausted lineages, GS first), r3,
r4, r5 (second tries) and r6 (secondary blockers found under 2.6). These are targeted rounds beyond the 3-attempt bound,
on the D4 precedent. The **choice** is the first eligible attempt in the authoritative trial state
(`R2/trial-r2c/state`), never the round's own decide step.

Note: the round decide step is NOT policy-complete. It said AUTO for some attempts that the full state blocks (e.g. S2).

12 corrected versions were chosen (`R2/choice2/media-add-p10a2.jsonl`). They are carried into documents by
`docs/v2-phase10a/september-edition-r4/`, in which only the audio refs move (`make-pilot-edition.py` check). The source
list is `docs/v2-phase10a/release/september-sources-r4.txt`. `september-edition-r3` and `september-sources-r3.txt`
(2.6.1) are superseded and unused.

| Replaced | New | Lesson |
| --- | --- | --- |
| MS-0917-1-PROMPT@4 | @9 | 2026-09-17-MS (kept) |
| MS-0922-3-HELP@1 | @2 | 2026-09-22-MS (kept) |
| MS-0924-1-RETRY@1 | @2 | 2026-09-24-MS (kept) |
| GS-0915-A2-POS@1 | @3 | 2026-09-15-GS (**recovered**) |
| GS-0921-A3-HELP@1 | @4 | 2026-09-21-GS (**recovered**) |
| GS-0923-A2-HELP@3 | @4 | 2026-09-23-GS (**recovered**) |
| GS-0918-A1-HELP@1, GS-0918-A1-PROMPT@1 | @4, @2 | 2026-09-18-GS (still blocked by A3-POS@3) |
| GS-0924-A1-INTRO@1 | @4 | 2026-09-24-GS (still blocked by A3-HELP@3) |
| PS-0914-A2-RETRY@1, PS-0914-A3-POS@1 | @7, @2 | 2026-09-14-PS (still blocked by A2-HELP@4) |
| PS-0930-A2-RETRY@1 | @3 | 2026-09-30-PS (still blocked by A3-INTRO@1) |

**Exclusion.** Activity-level exclusion needs a content edit (TD-79), so unresolved files exclude their **lesson** through
the gate.
