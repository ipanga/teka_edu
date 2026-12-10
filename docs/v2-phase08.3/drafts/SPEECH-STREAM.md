# Phase 08.3: speech stream report (draft for the coordinator)

- Branch: `claude/v2-p083-speech`
- Worktree: `/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu`
- Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/speech/`

Scope and limits:

- **No agent listened to any audio.** Every verdict below is automatic, and none of them is a human decision.
- No production speech, no deployment, no push. V1 is unchanged and V2 stays disabled.
- Self-review only. The independent review's findings (m1, m3, m5, m6, N4, N5) were fixed here. Their re-verification
  belongs to a fresh-context reviewer.

## 1. Owner export → ledger /5, byte-identical adoption

- Ledger: `docs/v2-phase08.3/audio/decisions-ledger.json` and `DECISIONS-LEDGER.md`
  (tool: `tools/audio-prep/teka_audio/ledger_p083.py`)
  - import `082-comparaison-2026-12-10`
  - export sha256 `0823dbc067ff5cf11e9d7a833f82f7305148c6b81a7f9fa5d3d0429330c026ff`
  - 74 rows:
    - test renders: 44 accepter, 1 refuser, 1 a_regenerer;
    - originals: 28 refuser.
  - 15 undecided (already decided in 08); 0 integrity problems.
  - An A/B refusal of an original is recorded as a preference in context, not as a defect label.
- Adoption: `phase083/speech/adoption/`, containing `adoption.json`, `compare.json`, `versions.jsonl`, `audio/`,
  `provenance/` and `SHA256SUMS` (77 lines). Tools: `adoption_p083.py` (container) and `adoption_p083_host.py` (QA venv).
  - Conditions:
    - C1: the text equals every lesson use.
    - C2: the recorded request, rebuilt with the current code, equals the p082.3 policy plan (segments, lead, tail).
    - C3: voice and settings match.
    - C4: format and loudness pass.
    - C5: the pinned verifier aeb82d9 decision is not AUTO_FAIL and has no critical finding.
  - Measured:
    - 46 candidates, of which 44 owner-accepted.
    - **37 adopted** byte-identical as new versions; `productionApproved` stays false.
    - 6 of the 37 carry an anti-hiss deviation: a bare [ply] before a consonant, where a regeneration would request
      plyː. The p082.3 default plan is the reference, because the anti-hiss form is regeneration-only.
  - Accepted but not adopted (7):
    - 0915-A1-INTRO `__plys` and 1002-3-INTRO `__plys`: QA AUTO_FAIL (phones_many; possible forbidden liaison
      « en bas / en haut »). **Owner question.**
    - 0911-A1-INTRO `__plySEC`, 1102-2-RETRY `__ply` and `__plySEC`, 1221-3-INTRO `__ply` and `__plySEC`: C2 fails.
      The request was ply / plˌy, but the policy output is plyː (group-final).
  - Version refs: across the batch items, every 08.2 / 08.3 regeneration store and the 37 adoptions (5,005 refs),
    each ref maps to exactly one sha256. No adopted ref appears in `content/v2`.
  - **`versions.load_legacy` was NOT extended.** M1 (ambiguous legacy refs beyond Phase 08) is left to the release
    stream.

## 2. « plus » policy: no rule change

- Every owner-accepted `__plys` render matches the policy.
- The refused bare `__ply` renders were refused for the hiss (a realization problem), not for the form.
- No owner/policy conflict, so no « plus » rules change.
- **Correction to the brief:** `__plySEC` requested **plˌy** (secondary stress), not plyː. The plyː challenge renders
  are `__plyLONG` and were not on the owner page.
  - The owner's acceptance is therefore evidence for plˌy.
  - plyː has never been heard by the owner.
  - **Owner decision:** should the anti-hiss regeneration form be plyː or plˌy?
- Rules changed only for names (NAME-REF, inactive). Request diff `p082.3` → `p083.1` over the 4,726 texts:
  **0 requests changed**, 0 errors (`phase083/speech/request-diff/summary-p082d-vs-p083a.json`).

## 3. COMPARE5

Dataset: `phase083/speech/compare5/compare5.json` (with `SHA256SUMS`). For each of the 5 refs it holds: the accepted
original (never touched), the owner history, the verifier « plus » times, the policy per occurrence and the regen-p083
candidates.

| Ref | Original | Candidate(s) |
|---|---|---|
| COMPARE-1-INTRO | 1a03be91… | @2 FAIL, @3 FAIL (phones_many): **escalated, no further attempt** |
| COMPARE-1-PROMPT / 3-PROMPT | c09840b3… (same bytes) | @2 514fe887… FOCUSED_REVIEW (« plus » UNCERTAIN) |
| COMPARE-1-RETRY | f42edd9c… | @2 1f6c4f25… FOCUSED_REVIEW |
| COMPARE-3-RETRY | 844e6a5d… | @2 cf7b357b… FOCUSED_REVIEW |

Pilot baseline refs are byte-pinned. A candidate can be bound only through an owner-authorized new baseline edition.

## 4. plyː validation set

Set: `phase083/speech/plyy/plyy-samples.json` (seed 20261210).

- 12 samples: 4 phrase-final (all available) and 8 mid-phrase before a consonant (out of 20).
- The before-vowel stratum is empty, because the policy gives [plyz] there.
- Each sample holds the before/after sha256, the files, the verifier verdicts and the passage windows (±0.8 s).
- 13 owner decisions on the challenge `__ply` / `__plySEC` renders are listed as existing evidence (plˌy, not plyː).

## 5. /s/ vs /z/ (bounded)

The probe was pre-registered before any measurement, in commit `667132e`:
`tools/audio-prep/config/sz-probe-prereg.json` and `tools/audio-prep/teka_audio/sz_p083.py`.

- Design: 12 lexical minimal pairs (6 dev, 6 held-out), carrier « Je dis <mot> maintenant. », 3 grades × 2 seed
  bases. These are siwis test renders only, not production.
- Measurement: the sibilant span comes from the piper id alignment. The primary rule is voicing ratio ≥ T → /z/.
- Run: renders 12:45:35–12:46:34Z (`phase083/speech/sz/`, exit=0). 144 rows, 0 excluded.
- The held-out set was evaluated **once** (`sz-heldout-once.json`; a second run is refused).

| Held-out (T = 0.1665, fitted on dev) | decided /s/ | decided /z/ |
|---|---|---|
| true /s/ (36) | 36 | 0 |
| true /z/ (36) | 33 | 3 |

- Dev balanced accuracy is 0.54.
- Held-out z→s errors: 33/36 (Clopper-Pearson upper bound 0.98).
- **Not reliable: /s/ vs /z/ stays human-routed (TD-43). Stopped here, as pre-registered.**

Descriptive notes only (no decision is made on them, no retuning):

- The median voicing ratio is 0.0 for both classes. The primary feature as specified (10-ms frames, 70–400 Hz lag)
  probably cannot resolve voicing in short spans of about 35–46 ms.
- The secondary low/high-frequency ratio differs: median −32.5 dB for /s/ against −5.4 dB for /z/. Using it would
  need a NEW pre-registration on new data. It was not used here.
- m2 (hiss inside the last 70 ms of the vowel, or after a 100–150 ms silence): the « plus » verifier was **not**
  changed. Doing so would need a new verifier version and a pre-registered held-out rerun, which was not within this
  time box. The gap stays open; files remain human-routed.

## 6. Names dictionary

See `docs/v2-phase08.3/PRONUNCIATION-REFERENCE-DICTIONARY.md`. In short:

- 6 names, all `pending_owner`.
- Gated by owner export on the exact reference sha256.
- NAME-REF is inactive, so 0 requests changed.

## 7. The 433 « name only » items (MRR §5)

Source: `phase083/speech/names433/names433.json` (`names433-run1.json` is the earlier run).

- Measured S5 = **438** against 433 published. The reason is the « plus » batch file: 60 FAIL now against 63, and
  14 UNCERTAIN against 15.
- After approval:
  - 53 have no other reason;
  - 385 move to S6 121, S1 101, S2 97, S4 30, S3 22, S7 14.
- All 438 are stored library files without recorded phoneme ids. They therefore stay in full listening (MRR §4,
  condition 2) until verified or regenerated. **Name approval alone moves 0 to sampling.**

## 8. Checksum dedupe and the reuse rule

Report: `phase083/speech/dedupe/dedupe.json`.

- 4,717 byte sets carry 5,005 uses: 4,726 batch items (4,447 distinct), the regenerated versions and the adoptions.
- 84 byte sets have several uses; all 84 share the same text and role.
- 111 byte sets carry a human decision. 0 have conflicting decisions. 1 decided byte set has several uses.

Code: `speech_state.reuse_check` / `require_reusable`. A decision transfers only if the bytes **and** the text, role
and request sha256 are equal.

- A policy-version change with an identical request is noted but allowed.
- A missing request refuses the transfer, so stored library files never transfer automatically.
- Wired into `docs/v2-phase08.2/tools/bind-regen.py` (optional approvals argument). It fails closed.
- Tests: `tests/test_p083.py::ApprovalReuse`.

## 9. COMPARE-2-RETRY and PS-0911-A1-INTRO

No new render was made, because policy versions already exist in `phase082/speech/regen`:

- COMPARE-2-RETRY@2 `1e88cf50…`: plyː, « plus » PASS, QA HUMAN_REVIEW_REQUIRED → FOCUSED_REVIEW. It cannot be bound
  (pinned pilot baseline).
- PS-0911-A1-INTRO@2 `638443b1…`: same status.

Both are in the plyː set.

## Review fixes (independent review FINDINGS.md)

- **m1** `phonctl.align_words` is now positional. Unplaced words and leftover tokens are refused at render time
  (`DiscardedOverride`). Check over 4,726 texts × 2 planners: **0 unplaced words, 0 leftover tokens,
  0 discarded decisions**, 295 « plus » placed (`phase083/speech/request-diff/alignment-check.json`).
- **m2** (verifier windows): investigated within task 5. The verifier is unchanged, so no new verifier version and
  no rerun.
- **m3** regeneration reasons now come from `selective.render_reason`: 18 relabels (10 regen-delta, 8
  regen-unresolved). `regen_decide.targeted` allows AUTO_PASS only for « plus » reasons. Overlay:
  `phase083/speech/routing-fixes/routing-fixes.json`. MS-0924-2-RETRY@2 and MS-0915-3-HELP@3 move
  **AUTO_PASS → FOCUSED_REVIEW** (category C); the 08.2 binding has 0 AUTO_PASS left.
- **m5** figures (measured): **230 recordings regenerated, 235 new versions, 225 bound media = 217 distinct files**.
- **m6** `historical-stores.json` `p083.1` adds `liaison-forbidden/diag/store`, every 08.2 regeneration store, the
  08.3 store and the challenge set (fail-closed on a missing root).
- **N4** `regen_decide.check_exit` refuses any receipt other than exit=0.
- **N5** the main guard of `test_p082` was moved to the end.

## Tests

The audio-prep suite was run in Docker under the heavy lock (`phase083/speech/checks/`). All three runs are
reported:

- **Run 1** (`tests-p083-run1-failed.log`): 193 tests, 1 failure. The `NAME-REF` registry example was marked
  `needsVoice` but cannot fire while pending.
  - Fix: the example is now `gatedExample` with `expectRule: null`.
  - New test: `test_p083::NameRefInactiveInPlanner` checks that the example does not fire in the planner.
- **Run 2** (`tests-p083b.log`): 194 tests, 1 failure, in `test_p07c::test_plys_s_audible` (min 20 ms < 30).
  - This test is unseeded: `acoustics.fricative_after` calls piper without a seed.
  - Its input is a fixed phoneme string, so the code changed here does not affect it.
  - A 5×4 variance probe (`flaky-plys-s-audible.log`) measured [plys] 30–70 ms and [ply] 0 ms.
  - The threshold was NOT changed. Reported as a pre-existing nondeterminism (debt: seed the helper).
- **Run 3** (`tests-p083c.log`): **194 tests OK** (15 skipped), exit=0.

Host QA venv: `tests.test_p083` (19 tests) and `tests.test_p07d` pass.

## Owner decisions

1. 6 name reference renders (accepter / refuser). Also: Malia [maljˈa] or [maliˈa]? Moïse lengthened before a pause?
2. Anti-hiss form: plyː (never heard) or plˌy (heard and accepted ×3)? The plyː set has 12 samples.
3. COMPARE5: keep the accepted [ply] originals as file-level exceptions, or take the [plys] candidates?
   COMPARE-1-INTRO has no passing candidate.
4. 0915-A1-INTRO / 1002-3-INTRO `__plys`: accepted by the owner but QA AUTO_FAIL (possible forbidden liaison
   « en bas / en haut »). Listen again for the liaison?
5. 0911-A1-INTRO / 1102-2-RETRY / 1221-3-INTRO plˌy / ply accepted renders: add a file-level exception, or wait for
   the plyː decision?

## Not done

- No listening. No owner gate is closed.
- `load_legacy` was not extended (M1 is left to release).
- The names listening page HTML is not built here (data only, for the review stream).
- COMPARE-1-INTRO has no passing [plys] candidate after 2 attempts.
