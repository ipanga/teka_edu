# Phase 08 AUDIO-QA: correction loop (2026-12-09, updated after the v2 re-review)

Nothing here is published or approved. Lesson binding exists only as a local builder DRY RUN (§4), status built_unapproved. Every render is a NEW candidate version (mediaId@n+1) in
the append-only store `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/corrections/store`,
with provenance (`check_provenance` clean), voice profile siwis-07b-poc, and a new listening requirement.

- **Selection.** `scripts/corrections.py plan` selected 100 items:
  - 52 library AUTO_FAILs with correctable critical findings;
  - 48 items whose lingref suspected defect was acoustically *confirmed*. For these, lingref's expected phones are forced on that one word with `{ipa:…|word}` markup. The displayed text is unchanged and the markup strips back to it.
- **Attempt 1.** Current versioned narration plan: 94 rendered; 6 skipped and escalated (5 need a recording slot, 1 had an ambiguous word occurrence).
  - Results: AUTO_PASS 6, HUMAN_REVIEW_REQUIRED 68, AUTO_FAIL 20.
- **Attempt 2.** Same plan plus a documented prosody/seed variation (lengthScale ×1.06, seed +101), applied to the 88 that did not pass.
  - Results: AUTO_PASS 4, HUMAN_REVIEW_REQUIRED 65, AUTO_FAIL 19.
- **Best result per original item (v1 decision rules, superseded).** AUTO_PASS 10, HUMAN_REVIEW_REQUIRED 70, AUTO_FAIL 14.

## 1. Re-decided under the v2 thresholds and routing (no new audio)
`scripts/corrections.py redecide` re-decides every evaluated candidate from its cached raw evidence and writes
`corrections/evaluated-v2.jsonl` (the v1 `evaluated.jsonl` is kept). Expectations: lingref rules p08.2.

| | AUTO_PASS | HUMAN_REVIEW_REQUIRED | AUTO_FAIL |
|---|---|---|---|
| attempt 1 (94), v1 → v2 | 6 → 0 | 68 → 83 | 20 → 11 |
| attempt 2 (88), v1 → v2 | 4 → 0 | 65 → 79 | 19 → 9 |
| best per original (94), v1 → v2 | 10 → 0 | 70 → 88 | 14 → 6 |

- Every v1 AUTO_PASS became HUMAN_REVIEW_REQUIRED: each text contains a routed category (number, liaison, « plus »,
  letter name) and AUTO_PASS is no longer possible for it.
- 19 v1 AUTO_FAILs became HUMAN_REVIEW_REQUIRED: the v2 rules no longer auto-fail an unconfirmed word finding next to
  a human-review form, and confirm extra words only by inserted phones.
- The second v2 round (glides, ordinals, counting « un/une », letter names, « quand/tout » liaison, lingref p08.2)
  changed no correction status.
- Escalated to humans after 2 attempts: all 94 rendered originals, plus the 6 skipped at render. None can be
  AUTO_PASS.

## 2. Forbidden liaisons: cause and rule fix (teka-rules/2026.12.09-p08.1)
- **What the planner asked for.** With the current rules, the planner still requests the forbidden liaison for 35
  media: `ɡʁˈɑ̃t e` (« grand et »), `ˈot e` (« haut et »), `œ̃n e`, `tʁwˈaz e`, `dˈøz e`, `bjˈɛ̃n e`, `kɑ̃t e`
  (`liaison-forbidden/plan-check.json`). espeak-ng puts the consonant on the LEFT word. The earlier hypothesis (the
  next word carries it) is wrong.
- **Fix.** New rule `LIAISON-FORBIDDEN-SCOPED` (drop the liaison consonant) fires only at the 35 boundaries pinned
  per media id in `tools/audio-prep/config/liaison-forbidden-scope.json`. The planner context carries the source
  media id; lingref is unaffected. Tests: `test_p07d.VoiceMarkupPlan.test_scoped_forbidden_liaison_only_for_listed_media`
  plus a registry voice example.
- **Request diff** (`scripts/request_diff.py`, all 4665 corpus narration texts, rule on vs off, source media id set
  as in rendering): exactly the 35 listed media change and no other (`liaison-forbidden/request-diff.json`). In the
  protected sets, only listed defects change:
  - 07-D set: 1 (MED2-DEC-V-GS-1230-1-RETRY « en haut et »);
  - 07-D.1 candidates: 1 (MED2-P04-VOICE-MS-0910-1-PROMPT « grand et »).
  - The 07-D.1 candidate render of that media carries a revised text (« Touche l’objet qui est grand et rond. »).
    The lesson text (« Touche le ballon ou la boîte qui est grand et rond. ») was rendered unchanged.
- **Why detection persisted after the earlier {ipa:} correction.** Those requests were already clean
  (`ɡʁɑ̃ e`, `œ̃ e`). The detector itself was the problem: a truncation control
  (`liaison-forbidden/truncation-control.txt`) used renders where the target word is synthesised as a separate
  phrase-final segment, so the voice never sees the following « et ». The recogniser still reports [t]/[n]/[z]
  there. When the same file is cut 40 ms into the pause, keeping every sample of the target word, the consonant
  disappears in 6/6. That points to a context prior of the phone recogniser, not to sound in the audio.
  - Caveat: at a segment-initial vowel a glottal attack could also read as [t]. That cannot explain [n] or [z].
  - Not proven without listening. The forbidden-liaison detector is therefore not trustworthy on these boundaries;
    the category stays routed to humans.
- **Re-renders (NEW versions @n+1, `liaison-forbidden/store`, rules p08.1, all 35 requests verified clean).**
  - Attempt 1: 35/35 HUMAN_REVIEW_REQUIRED, 0 AUTO_FAIL. The boundary consonant was still reported in 22.
  - Attempt 2 (×1.06, seed +101, those 22): 22/22 HUMAN_REVIEW_REQUIRED; still reported in 20.
  - All 35 are escalated to listening. Routing alone forbids AUTO_PASS for them.
- **Synthetic injected kind added:** `add_forbidden_liaison` (risk set 2, see CALIBRATION.md §5): on target 16/20;
  the same word was flagged on the clean render in 2/20.

## 3. Per item (old → new)
v1 = first decision rules; v2 = current rules. PASS = AUTO_PASS, HRR = HUMAN_REVIEW_REQUIRED, FAIL = AUTO_FAIL.
Every candidate is unheard, not approved and not published.

| Original | Reason | Candidate | a1: v1 → v2 | a2: v1 → v2 | p08.1 rule loop (a1 / a2) | Dry-run binding |
|---|---|---|---|---|---|---|
| MED2-DEC-V-GS-1204-2-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1216-1-POS@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1216-1-PROMPT@1 | word_substituted | @2 | FAIL → FAIL | FAIL → FAIL | — | refused (AUTO_FAIL) |
| MED2-DEC-V-GS-1216-2-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1216-3-RETRY@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1217-1-HELP@1 | lingref-confirmed | @2 | HRR → HRR | PASS → HRR | — | bound @2 |
| MED2-DEC-V-GS-1218-1-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1221-1-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1222-2-POS@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-GS-1230-1-RETRY@1 | lingref-confirmed | @2 | PASS → HRR | — | @3: HRR / — | bound @3 |
| MED2-DEC-V-GS-1230-2-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-DEC-V-GS-1231-3-INTRO@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-MS-1202-1-HELP@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-MS-1202-1-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-MS-1202-1-POS@1 | word_substituted | @2 | FAIL → FAIL | FAIL → FAIL | — | refused (AUTO_FAIL) |
| MED2-DEC-V-MS-1215-2-PROMPT@1 | lingref-confirmed | — | — | — | @3: HRR / — | bound @3 |
| MED2-DEC-V-MS-1217-1-RETRY@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-MS-1217-3-INTRO@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / — | bound @3 |
| MED2-DEC-V-MS-1223-3-INTRO@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-DEC-V-MS-1228-1-INTRO@1 | phones_many | @2 | FAIL → HRR | FAIL → HRR | — | bound @2 |
| MED2-DEC-V-PS-1202-3-INTRO@2 | phones_many | @3 | FAIL → FAIL | FAIL → HRR | — | bound @3 |
| MED2-DEC-V-PS-1222-1-POS@1 | word_substituted | @2 | FAIL → FAIL | FAIL → FAIL | — | refused (AUTO_FAIL) |
| MED2-DEC-V-PS-1222-2-RETRY@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-PS-1222-3-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-DEC-V-PS-1224-1-INTRO@1 | phones_many | @2 | FAIL → HRR | HRR → HRR | — | bound @2 |
| MED2-DEC-V-PS-1224-1-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-DEC-V-PS-1229-2-RETRY@1 | word_substituted | @2 | HRR → HRR | FAIL → FAIL | — | bound @2 |
| MED2-DEC-V-PS-1229-3-INTRO@1 | phones_many | @2 | HRR → HRR | FAIL → HRR | — | bound @2 |
| MED2-JAN-V-GS-0115-3-INTRO@1 | phones_many | @2 | HRR → HRR | FAIL → HRR | @3: HRR / — | bound @3 |
| MED2-JAN-V-GS-0115-3-POS@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / — | bound @3 |
| MED2-JAN-V-GS-0115-3-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | PASS → HRR | @3: HRR / HRR | bound @3 |
| MED2-JAN-V-GS-0118-1-INTRO@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / — | bound @3 |
| MED2-JAN-V-GS-0120-1-INTRO@1 | word_substituted | @2 | FAIL → HRR | FAIL → HRR | — | bound @2 |
| MED2-JAN-V-MS-0118-1-RETRY@1 | word_substituted | @2 | FAIL → FAIL | HRR → HRR | — | bound @2 |
| MED2-JAN-V-MS-0125-3-INTRO@1 | lingref-confirmed | @2 | HRR → HRR | PASS → HRR | @3: HRR / — | bound @3 |
| MED2-JAN-V-PS-0113-3-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / — | bound @3 |
| MED2-NOV-V-GS-1103-2-POS@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / — | bound @3 |
| MED2-NOV-V-GS-1103-3-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-NOV-V-GS-1103-3-INTRO@1 | lingref-confirmed | @2 | PASS → HRR | — | @3: HRR / — | bound @3 |
| MED2-NOV-V-GS-1112-3-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-GS-1113-3-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-GS-1113-3-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-NOV-V-GS-1118-1-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-NOV-V-GS-1123-2-INTRO@1 | phones_many | @2 | HRR → HRR | FAIL → HRR | — | bound @2 |
| MED2-NOV-V-MS-1102-3-INTRO@1 | word_missing | @2 | FAIL → FAIL | HRR → HRR | — | bound @2 |
| MED2-NOV-V-MS-1111-2-POS@1 | lingref-confirmed | @2 | FAIL → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-MS-1117-1-POS@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-MS-1117-1-RETRY@1 | word_substituted | @2 | FAIL → FAIL | FAIL → FAIL | — | refused (AUTO_FAIL) |
| MED2-NOV-V-MS-1117-2-INTRO@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-NOV-V-MS-1119-1-INTRO@1 | phones_many | @2 | HRR → HRR | FAIL → FAIL | — | bound @2 |
| MED2-NOV-V-MS-1120-3-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-NOV-V-MS-1124-1-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-MS-1124-2-PROMPT@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-PS-1111-2-PROMPT@1 | word_substituted | @2 | PASS → HRR | — | — | bound @2 |
| MED2-NOV-V-PS-1118-3-PROMPT@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-PS-1120-2-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-NOV-V-PS-1123-1-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-NOV-V-PS-1125-3-PROMPT@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-OCT-V-GS-1002-2-INTRO@1 | phones_many | @2 | FAIL → HRR | FAIL → HRR | — | bound @2 |
| MED2-OCT-V-GS-1015-1-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-GS-1015-1-RETRY@1 | word_substituted | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-GS-1015-2-HELP@1 | word_extra | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-GS-1019-3-POS@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-OCT-V-GS-1023-1-INTRO@1 | phones_many | @2 | FAIL → FAIL | FAIL → FAIL | — | refused (AUTO_FAIL) |
| MED2-OCT-V-GS-1023-1-POS@1 | word_substituted | @2 | FAIL → FAIL | HRR → HRR | — | bound @2 |
| MED2-OCT-V-MS-1014-1-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-MS-1019-1-HELP@1 | lingref-confirmed | @2 | PASS → HRR | — | — | bound @2 |
| MED2-OCT-V-MS-1019-2-HELP@1 | lingref-confirmed | @2 | PASS → HRR | — | — | bound @2 |
| MED2-OCT-V-MS-1019-3-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-MS-1021-1-HELP@1 | lingref-confirmed | @2 | FAIL → HRR | FAIL → HRR | @3: HRR / — | bound @3 |
| MED2-OCT-V-MS-1021-1-POS@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-OCT-V-MS-1021-2-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-MS-1026-1-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-OCT-V-MS-1026-3-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / — | bound @3 |
| MED2-OCT-V-MS-1030-2-INTRO@1 | word_extra | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-OCT-V-PS-1002-3-INTRO@1 | phones_many | @2 | FAIL → HRR | FAIL → FAIL | — | bound @2 |
| MED2-P04-V-MS-0901-1-INTRO@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-P04-V-MS-0902-1-INTRO@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-GS-0918-A3-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-GS-0924-A3-HELP@1 | word_substituted | @2 | FAIL → FAIL | FAIL → FAIL | — | refused (AUTO_FAIL) |
| MED2-P04-VOICE-GS-0924-A3-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-MS-0910-1-POS@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-P04-VOICE-MS-0910-1-PROMPT@1 | lingref-confirmed | @4 | HRR → HRR | HRR → HRR | @5: HRR / HRR | bound @5 |
| MED2-P04-VOICE-MS-0910-1-RETRY@1 | lingref-confirmed | @2 | HRR → HRR | PASS → HRR | @3: HRR / — | bound @3 |
| MED2-P04-VOICE-MS-0914-3-HELP@1 | phones_many | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-MS-0915-3-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-MS-0921-1-POS@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-P04-VOICE-MS-0921-2-INTRO@1 | phones_many | @2 | FAIL → HRR | FAIL → HRR | — | bound @2 |
| MED2-P04-VOICE-MS-0921-3-INTRO@1 | phones_many | @2 | FAIL → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-MS-0922-1-HELP@1 | lingref-confirmed | @2 | PASS → HRR | — | — | bound @2 |
| MED2-P04-VOICE-MS-0929-1-POS@1 | word_missing | @2 | HRR → HRR | HRR → HRR | — | bound @2 |
| MED2-P04-VOICE-PS-0914-A2-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-P04-VOICE-PS-0915-A1-INTRO@1 | phones_many | @2 | FAIL → FAIL | FAIL → HRR | — | bound @2 |
| MED2-P04-VOICE-PS-0924-A1-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |
| MED2-P04-VOICE-PS-0924-A3-HELP@1 | lingref-confirmed | @2 | HRR → HRR | HRR → HRR | @3: HRR / HRR | bound @3 |

Skipped at render (escalated, no candidate): MED2-DEC-V-MS-1215-2-PROMPT@1 (ambiguous ipa override (escalate): quand); MED2-DEC-V-GS-1203-1-POS@1 (needs a recording slot (human track)); MED2-DEC-V-GS-1203-3-HELP@1 (needs a recording slot (human track)); MED2-DEC-V-GS-1203-3-POS@1 (needs a recording slot (human track)); MED2-DEC-V-GS-1230-3-POS@1 (needs a recording slot (human track)); MED2-DEC-V-GS-1215-3-HELP@1 (needs a recording slot (human track))

## 4. Package-builder dry run (built_unapproved)
- **Binding** (`tools/bind-candidates.py`). One candidate per original. Only AUTO_PASS or HUMAN_REVIEW_REQUIRED are
  bound; AUTO_FAIL never is. The p08.1 loop supersedes the earlier candidate of the same media, and attempt 1 is
  preferred.
  - Result: 95 originals, **89 bound** (all HUMAN_REVIEW_REQUIRED: 35 from the p08.1 loop, 54 from the correction
    loop).
  - **6 refused**: AUTO_FAIL on every attempt, listed in the table.
  - The version number is the only text changed in each lesson file, including the December lesson-level `media` lists.
  - Record: `builder-dryrun-binding.json`.
- **Lessons affected: 62.** September 13, October 10, November 16, December 17, January 6.
- **Dry run** (`tools/dryrun-builder.sh`, run `phase08/audioqa/builder-dryrun/run-1`). The procedure follows the
  07-D.1 content stream:
  - disposable store;
  - candidate sources only via a local, unpushed commit object `refs/p08audioqa/dryrun-candidates` (7ef1aeb, base
    e3c7092);
  - candidate media roots built append-only from the Phase 08 readiness roots (`tools/append-media-root.py`).
- **Result: 54/54 steps PASS** (`builder-dryrun-run-1-steps.tsv`).
  - Base: five first releases plus the September edition-2 correction.
  - Per month:
    - without the candidate media, the build is refused (`pinning_failed`);
    - the base rev gives `nothing_to_publish`;
    - the candidate build, verify, install and ledger succeed;
    - a rebuild gives `nothing_to_publish`.
  - Candidate builds hold exactly the bound lessons as corrections: 13 / 10 / 16 / 17 / 6 editions, with
    `builderDirty` false.
  - Nothing was published, no database was touched, and no owner-preview file was written.
- **Not done:** none of the 89 bound files has been heard. Binding them is a technical check only. Every one still
  needs the owner's listening decision before any real build.
