# Phase 10-A CONTENT: eligibility reconciliation and automatic corrections (2026-12-12)

Author: Claude Code (CONTENT workstream), branch `claude/v2-p10a-content`. This is a self-review and not an independent
review. No audio was played by any agent. No production access was used, nothing was published or signed, and no owner
key was used. Audio policy `teka-audio-acceptance/2.5.0` is unchanged: the engine is `autoaccept.py` as at `aa4fd667`.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content/` (below: `EV/`).

## 1. Inputs and why freeze-final-13 is the latest

| Input | Path | sha256 |
| --- | --- | --- |
| 318 lessons list | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/readiness/lessons-318.json` | `5bf1d4ede487e9a8a51c7a57ea7eea1ad7f9a07e913b9f4d44f35a05e9d74327` |
| acceptance state | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/freeze-final-13/acceptance-state.json` | `73c9a4cfcee44f0b179109a49e1d2641b8f77d19b86999d3ea355f0bcf7f66e9` |
| lesson eligibility | `…/freeze-final-13/lesson-eligibility.json` | `cd0de8cc0322dc553412d7e7acbefa6250ddd572ae4676d14a59cc68998e17ed` |
| pilot audio gate | `…/freeze-final-13/audio-gate-pilot.json` | `d0d28ac856cfcb465f66780dccc5017d2e3748dc2e6968f140d981581357d0c3` |
| freeze sums | `…/freeze-final-13/FREEZE.SHA256SUMS` | `7619f44954e7d172c91e3a26cd1c610cf6fd446a7659b7c359f03c5e1f6a380d` |
| pilot manifest | `…/freeze-final-13/inputs/pilot-manifest-09a1.json` | `3c6f9a451bd185cc062c0ff0c851f7fcad4cd8fa404822971742d98d1ba8a240` |
| published pilot gate (freeze-final-11) | `…/freeze-final-11/audio-gate-pilot.json` | `5410343c0b24bf9af290fb3fc6e5235b9c0dc01b6a155b4fcf1fddd764d73ff5` |
| published package | `…/phase09a1/release/pilot-package-bd220d6a/release` | package `e164344b…`, media `758206a9…` |

freeze-final-13 is the latest freeze, for these reasons:
- `phase09a1/` contains freeze-final-11, freeze-final-12 and freeze-final-13. The README of freeze-final-13 states policy 2.5.0 and says "Supersedes freeze-final-12".
- Its `build.exit` reads `exit=0 commit=aa4fd667`.
- `phase09a2-prod` and `phase09b-prod` contain production operations only, and no freeze.
- `docs/v2-phase09b/RELEASE-PLAN.md` §5–6 records the same history: policy 2.4 on freeze-12, then policy 2.5 on freeze-13 at aa4fd667.

All 318 source documents still match the sha256 values in lessons-318. The published 24 editions were gated by freeze-final-11. Their audio is identical, ref for ref and sha256 for sha256, in freeze-13 and in the new Phase 10-A freeze.

## 2. Reconciled counts

Script: `EV/tools/reconcile.py`.
- Per-lesson rows, the table and primary classes for the freeze-13 basis: `EV/analysis/reconcile-ff13.json` (sha256 `88548c39…`).
- The same after Phase 10-A: `EV/analysis/reconcile-p10a.json` (sha256 `977861cf…`).
- September is judged by the audio gate, which binds each slot's intended document. October to January are judged by lesson-eligibility.

| | freeze-13 basis | after Phase 10-A (freeze-p10a-1) |
| --- | --- | --- |
| Developed | 318 | 318 |
| Audio-eligible | 179 (September remainder judged on old audio) | **179** (every September slot now gate-backed) |
| Published (pilot) | 24 | 24 |
| Eligible, not published | 155 | 155 (25 of them in September: the next package) |
| Blocked | 139 | 139 |

### Why the figures differ from 318 / 178 / 154 / 140

1. **2026-09-03-GS.** lesson-eligibility still classes this lesson as blocked, because it judges the old COMPARE-3-POS@1 audio. The lesson is actually published as edition 4 and is gate-eligible. The 140 therefore included one published lesson. The correct figures are 179 eligible, 155 eligible and unpublished, and 139 blocked.
2. **2026-09-14-MS and 2026-09-16-GS.** These two lessons ship as 07-D.1 corrected editions. The new audio of those editions (MS-0914-2-INTRO@3, GS-0916-A1-HELP@3) was REGENERATION_REQUIRED. lesson-eligibility had judged the old current-release audio instead. On the gate basis, the September remainder before Phase 10-A therefore had 23 eligible lessons, not 25. The Phase 10-A corrections bring it back to 25 (§4).

### Per month × grade (after Phase 10-A)

| Month | Grade | Developed | Eligible | Published | Blocked | Blocking classes (primary, lessons) |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-09 | GS | 22 | 13 | 8 | 9 | pronunciation 7, number 2 |
| 2026-09 | MS | 22 | 19 | 8 | 3 | number 2, pronunciation 1 |
| 2026-09 | PS | 22 | 17 | 8 | 5 | number 3, pronunciation 1, owner-refused recording 1 |
| 2026-10 | GS | 22 | 10 | 0 | 12 | number 4, pronunciation 2, missing assets 2, rule/name/liaison 2, assessment sound 1, word error 1 |
| 2026-10 | MS | 22 | 13 | 0 | 9 | assessment sound 4, pronunciation 2, number 2, rule 1 |
| 2026-10 | PS | 22 | 16 | 0 | 6 | number 3, pronunciation 2, rule 1 |
| 2026-11 | GS | 21 | 11 | 0 | 10 | missing assets 3, pronunciation 3, assessment sound 2, rule 1, number 1 |
| 2026-11 | MS | 21 | 9 | 0 | 12 | assessment sound 3, pronunciation 3, word error 2, number 2, missing assets 1, rule 1 |
| 2026-11 | PS | 21 | 11 | 0 | 10 | assessment sound 5, pronunciation 2, missing assets 1, number 1, word error 1 |
| 2026-12 | GS | 22 | 8 | 0 | 14 | number 4, missing assets 4, pronunciation 4, rule 1, assessment sound 1 |
| 2026-12 | MS | 22 | 12 | 0 | 10 | pronunciation 3, number 3, assessment sound 2, word error 1, rule 1 |
| 2026-12 | PS | 22 | 14 | 0 | 8 | assessment sound 4, pronunciation 3, rule 1 |
| 2027-01 | GS | 19 | 5 | 0 | 14 | pronunciation 6, number 5, missing assets 2, assessment sound 1 |
| 2027-01 | MS | 19 | 11 | 0 | 8 | number 3, assessment sound 3, pronunciation 1, missing assets 1 |
| 2027-01 | PS | 19 | 10 | 0 | 9 | pronunciation 2, assessment sound 2, missing assets 2, rule 1, number 1, regeneration open 1 |
| **Total** | | **318** | **179** | **24** | **139** | |

The blocked lessons by primary class are:

| Primary class | Lessons |
| --- | --- |
| corroborated pronunciation finding | 42 |
| number word | 36 |
| assessment sound | 28 |
| missing assets | 16 |
| rule word, name, liaison or « plus » | 10 |
| confirmed word error | 5 |
| owner-refused recording | 1 |
| regeneration still open | 1 |

A lesson is counted once, under its first class in that order of severity.

## 3. The 139 blocked lessons: what automation can still fix

Sources: `EV/analysis/blocking-files-ff13.json` (sha256 `f9be54ac…`) and `EV/analysis/autocorrectability-summary.txt`.

| Blocking files | Count | Auto-correctable? |
| --- | --- | --- |
| Assessment sounds (authentic sounds, no automatic judgement possible) | 122 | No: human or replacement sound |
| Pronunciation finding corroborated, bounded regeneration exhausted (3–9 attempts) | 91 | No: human |
| Number word, exhausted | 45 | No: human (OWNER_COUNTING covers only canonical « un »/« deux » at 1.1) |
| Rule word, name, liaison or « plus », exhausted | 12 | No: human |
| Confirmed word error, exhausted | 7 | No: human |
| Regeneration still open | 5 (+2 September corrected-edition files) | **Yes, attempted (§4)** |
| Owner-refused recording, exhausted | 1 | No: human |

By lesson:

| Lesson group | Count |
| --- | --- |
| Human only | 118 |
| Mixed (an automatic candidate plus a human blocker) | 4: 2026-09-09-PS, 2026-10-02-PS, 2026-12-02-GS, 2027-01-18-MS |
| Missing assets | 16 |
| All blockers automatic candidates | 1: 2026-11-03-PS |

**Estimate made before regenerating:**
- At most 2 September-remainder lessons could become eligible (09-14-MS and 09-16-GS).
- 2026-09-09-PS could become eligible only if its counting RETRY was covered.
- 2026-11-03-PS and 2026-10-02-PS could become eligible only if the shared « une » INTRO was cleared.
- No other lesson can move without a human.

Two September texts begin with the article « Un exemple ». An article « un » anywhere in the text blocks the counting coverage rule for 2026-09-02-MS and 2026-09-09-GS. Fixing them needs an educator to change the text.

## 4. Automatic corrections run (local Piper siwis, the existing pipeline)

All corrections used the same pipeline as Phase 09-A.2:
1. task3 plan and render;
2. QA items;
3. expect_batch;
4. whisper and phone analysis;
5. « plus » measurement;
6. `task5 decide` and `final-decide`.

Each correction ran up to three bounded attempts: seed+303 ×1.0, seed+404 ×1.06, seed+505 ×0.95. Every attempt's evidence is under `EV/audio/c1`, `c2` and `c3`. Receipts: `c1/c1.exit`, `c2/round-D-G.exit`, `c2/round.exit` (D4), `c3/round.exit`, and per-attempt `step.exit` files, all exit=0. New versions were added (@N+1…); nothing was overwritten.

| Unit | File (lesson) | Attempts | Result | Chosen |
| --- | --- | --- | --- | --- |
| A | PS-0909-A3-POS@1 (2026-09-09-PS) | 3 | a1 AUTO_ACCEPTED | **@2** `2f96b119…` |
| B | PS-0909-A1-RETRY (2026-09-09-PS), canonical counting text | 3 | B1 « un » heard with p 0.71/0.61/0.77 (< 0.80, not covered by 2.5); B2/B3 heard « a » / « Oh » | none: **human** |
| G | GS-0916-A1-HELP@3 (2026-09-16-GS, corrected edition) | 3 | 3/3 AUTO_ACCEPTED, transcription exact | **@4** `0c21b4cb…` |
| D | MS-0914-2-INTRO@3 (2026-09-14-MS, corrected edition) | 3 | REGENERATION_REQUIRED; `final-decide` would make all three OWNER_POLICY_ACCEPTED. The transcriber heard « chaussées » for « chaussettes » every time and the phones show /t/ deleted, but the verifier emitted no word finding | **not chosen** (meaning-changing; see §5) |
| D4 | same, occurrence-specific `{ipa:ʃosˈɛt\|chaussettes}` | 1 | REGENERATION_REQUIRED → OWNER_POLICY_ACCEPTED after exhaustion (persistent uncorroborated phone_ordinary_word on the liaison). The transcriber hears « chaussettes » twice | **@7** `d469f852…` |
| N | NOV/OCT-PS-1103/1002-1-INTRO@1 (« une » ×3; 2026-11-03-PS, 2026-10-02-PS) | 3 | number_vowel each time | none: **human** |
| K | DEC-GS-1202-3-HELP@3 (2026-12-02-GS) | 3 | a2 AUTO_ACCEPTED | @5 `6e6698cc…` available. The lesson stays blocked by other human files, and the December document was not changed (out of scope) |
| J | JAN-MS-0118-1-RETRY@1 (2027-01-18-MS) | 3 | word errors (« membres » / « l'aimente ») | none: BLOCKED, **human** |

The excluded pilot days were rechecked:

| Lesson | Result |
| --- | --- |
| 2026-09-09-PS | A3-POS fixed. Still blocked by the counting RETRY. |
| 2026-09-02-MS | 4 number files, exhausted. The « Un exemple » article blocks the counting rule. |
| 2026-09-09-GS | Number file, exhausted. Same article issue. |

None of the three can be fixed automatically.

### Re-evaluation with the existing QA: freeze `EV/freeze-p10a-1/`

The freeze contains:
- the freeze-13 inputs, copied unchanged;
- the C-round results;
- the 4 chosen versions (`inputs/media-add-p10a.jsonl`, sha256 `071579d0…`);
- the regen state, to which the Phase 10-A lineages were added, with existing entries only gaining a `p10a` field;
- the generation index and ASR tokens, rebuilt with the same commands plus the c1–c3 roots: 8 253 files and 7 782 records, 0 conflicts;
- a September-wide pilot manifest (`pilot_manifest_09a1.py --window 2026-09-01 2026-09-30`, sha256 `b329fe67…`).

Outputs:
- `acceptance-state.json` `284688d9…`
- `audio-gate.json` `199869f6…`: 66 slots, 49 eligible
- `lesson-eligibility.json` `fb241774…`
- `FREEZE.SHA256SUMS`: the file has sha256 `dcfb2abc…`

The gate keeps the 24 published lessons with identical refs and sha256 and all eligible. 2026-09-14-MS and 2026-09-16-GS become eligible, and 2026-09-09-PS stays excluded.

**Resulting eligibility:**
- September remainder (2026-09-14..30): 25 of 39 lessons are audio-eligible.
- Overall: 179 / 318, unchanged in number, but every September figure is now backed by the gate.

## 5. Residual risks (reported, not a listening queue)

- **Verifier gap.**
  - What happened: for D1–D3 the whisper transcriber heard a different, meaning-changing word (« chaussées »). The verifier emitted no `word_*` finding. Under the general approval, `final-decide` would have accepted those files.
  - What was done: those three attempts were not chosen.
  - Recommendation (technical debt): let a transcriber-only word substitution that also changes the phones corroborate a finding, so that it can never be accepted by policy.
  - The c1 render step also recorded `dirty=1`, because of an uncommitted edit under `tools/audio-qa`. The audio-prep code was unchanged, and the edit was committed as 779d8333.
- **Divergences in the 25 package lessons.** `EV/analysis/asr-divergence-sept-rest.json` (sha256 `5723aeb8…`) lists 47 eligible files whose transcription differs from the text. Most are names or homophones: Oka → « aucun » / « au cas », seau/sceau, balai/ballet, sourit/souris, bâille/baille. The transcriber-only items an educator might want to know about are:
  - « il » → « elle » (GS-0928-A2-POS@2);
  - « compte » → « contre » (MS-0928-3-HELP@1);
  - « dans » → « gants » (MS-0917-1-PROMPT@4, OWNER_POLICY);
  - « tasses que » → « tasks » (MS-0916-1/2-PROMPT@1);
  - « où » dropped (MS-0917-1-INTRO@1);
  - « Exemple » dropped at the start of a sentence (MS-0914-3-INTRO@1, MS-0916-1-INTRO@1, MS-0930-1-INTRO@1).

  None of these items carries a phone or word finding, so policy 2.5 accepts them. The report exists so that a later pronunciation correction, versioned and content-only, can target them. Nobody is asked to listen.

## 6. Human gates per lesson

The per-lesson table for the 25 next-package lessons is in `NEXT-PACKAGE.md` §4.

For the 114 blocked lessons that are neither published nor in that package, the human decision is the primary class shown in the per-lesson rows of `EV/analysis/reconcile-p10a.json`:
- assessment sound: replace with an authentic sound, or exclude the activity;
- number, pronunciation or word: an educator rewords the text, or the activity is excluded;
- missing assets: illustrations follow the `WAITING_FOR_ILLUSTRATIONS` route.

No agent closes any of these gates.
