# Phase 08.2: « plus » verifier calibration results (verifier stream)

Status: **automated self-evaluation by the developing agent; not independent; no agent listened to any file.** No
human gate is closed here. Production stays disabled; `productionApproved` is `false` for every file.

Branch `claude/v2-p082-verifier`, worktree `/Users/Apple/.codex/worktrees/teka-v2-p082-verifier/teka_edu`.
Commits: c395a31 (review fixes M1, m1–m4), 34fb136 (verifier + dev tuning), adf5b54, then the export reproduction and batch commit,
1ac8908 (challenge evaluator, site), aeb82d9 (stable CLI, liaison guard, site checks).
Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/verifier`.

## 1. Review fixes (coordinator M1, m1–m4)

| Item | Change | Effect on the 08.1 batch |
|---|---|---|
| M1 | `expect._lr_variants`: no optional [ʁ] liaison after an -er verb (premier, dernier, léger, entier, fier kept). The variant + ʁ that lingref itself lists is also removed. | 217 expectations changed (14 AUTO_PASS, 203 HRR); **0 status moved** (839 / 3839 / 48 before and after; corrected candidates 219 HRR / 20 AUTO_FAIL unchanged). No recording realised the [ʁ]. |
| m1 | Allowlists: `phones.reviewMinWords` must be 1; unconfirmed severities limited to review/human/critical. | refusals, tested |
| m2 | `hiatusWords` fixed to qui / y / voici and only their [j] glide is exempt; a lost [w] in « voici » is a finding. | 147 → 147 files with a glide finding |
| m3 | The hiatus-insertion exemption requires a following expected vowel. | tested |
| m4 | Held-out ledger is keyed on the held-out **text set**, the split sha, the evaluation name and the config. Record paths are relative to the repo. A missing ledger that git knows is refused. | `heldout_once.py` uses it |

CALIBRATION.md was corrected:
- The « avancer » claim at line ~185 was corrected.
- Risk set 2's 63/63 is carried by routing.
- Risk set 1 was known before round 2 and was used to justify routing, so the claim that it « drove no change » is withdrawn.

Tests: 38 unit tests pass (`tools/audio-qa/tests`).

## 2. Why a dedicated verifier: the phone model is lexically biased

The WavLM CTC model (trained on espeak targets) gives P([ply]) ≈ 1 even over 220 ms of clear [s], where P(s) = 0 in
every frame. Alone on the dev split it falsely rejects 10 of 13 correct owner-labelled occurrences, so its likelihoods are
reported but never decide. Whisper and forced alignment are used only to **locate** « plus ».

The decision is acoustic. In the window after the aligned [y], the verifier measures:
- frication run duration (4–10 kHz share ≥ 0.35, zero-crossing rate ≥ 0.2, level within 30 dB of the region peak);
- voice-bar share (50–400 Hz) for [s] versus [z].

It also uses the next-word context. The acoustic block of `config/plusverify.json` was fixed a priori. The decision
block was chosen on dev (log `docs/v2-phase08.2/plusverify/tune-dev-log.json`). A first tuning run ranked synthetic FA
second and picked a degenerate mode. That run is disclosed and kept
(`tune-dev-log-run1-synthfirst.json`).

Rules that route to a human (UNCERTAIN):
- the next word starts with a fricative or sibilant;
- frication between 10 and 40 ms;
- a short voiced sibilant before a consonant (the owner accepted two such cases and rejected one);
- voicing between 40 % and 60 %;
- a decision margin that is too small.

## 3. Real labels (owner decisions, by sha256)

Split by normalised text. Split sha e8e25df0a8afd5ac…, 55/55 occurrences. Held-out was evaluated once: ledger row
`plusverify/1`, gitHead 34fb136, record `docs/v2-phase08.2/plusverify/heldout-once.json`.

Exact Clopper-Pearson 95 % confidence intervals are in brackets.

| Owner labels | Dev (tuning) | Held-out (once) |
|---|---|---|
| Sensitivity: wrong forms caught (FAIL) | 15/17 [0.64–0.99] | 8/8 [0.63–1] |
| False acceptance: wrong form → PASS | 0/17 [0–0.20] | 0/8 [0–0.37] |
| False rejection: correct form → FAIL | 2/13 [0.02–0.45] | 1/22 [0.001–0.23] |
| Correct occurrences passed automatically | 9/13 | 16/22 |
| Three-way accuracy among decided | 11/13 | 18/19 [0.74–1.00] |
| UNCERTAIN | 4/31 | 5/31 |

Held-out confusion (owner label → decided):
- rejected as « not ply » → plys 2;
- rejected as « not plys » → ply 5;
- ply → ply 9, ply → UNC 2;
- plys → plys 9, plys → UNC 3, plys → ply 1.

The sample is small. The intervals are wide and do not support any success claim.

## 4. Synthetic labels (requested form, not proof of the audio)

### 4a. Risk-set swaps, Phase 08 calibration

| | Dev | Held-out |
|---|---|---|
| Sensitivity | 11/12 | 10/12 |
| False acceptance | 1/12 | 2/12 |
| False rejection | 0/12 | 0/12 |

All three FAs are phrase-final « plus. » swaps (R066, R058, R064). Piper produced a clear [s] although [ply] was
requested, so the label is noisy and the FA count is likely too high.

### 4b. Speech challenge set

Source: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/challenge`, manifest sha cb32becd…, speech
commit 3c29c02. Size: 54 texts, 198 renders, 207 occurrences. The split is by text: 40 dev, 14 held-out.

How it was evaluated:
- Evidence and lingref expectations were computed afresh: 198/198 renders, sha verified.
- Labels are the **requested** form. plyː (anti-hiss [ply]) is counted as [ply]; no plˌy render was present.
- « Wrong » means requested ≠ policy form.
- **No retuning**: challenge dev was only evaluated. Config sha ebfbbcff… is the same as for §3, so §3 needs no post-hoc
  label.
- Held-out was run once under the ledger key `plusverify/1-challenge-p082`, at gitHead 1ac8908 with toolsDirty false.
- Records: `docs/v2-phase08.2/plusverify/challenge-dev-eval.json` and `challenge-heldout-once.json`.

The [ply]/[plys] separation gate only counts occurrences whose requested and policy forms are both in {ply, plys}.

| Challenge | Dev, all | Dev, without labelUncertain | Held-out, all | Held-out, without labelUncertain |
|---|---|---|---|---|
| Sensitivity | 51/58 | 47/48 | 19/24 | 16/18 |
| False acceptance | 5/58 = 8.6 % [2.9–19 %] | 0/48 [0–7.4 %] | 3/24 = 12.5 % [2.7–32 %] | 0/18 [0–18.5 %] |
| False rejection | 1/42 [0.1–12.6 %] | 0/38 [0–9.3 %] | 1/16 [0.2–30 %] | 0/14 [0–23 %] |
| Correct occurrences → PASS | 34/42 | 33/38 | 13/16 | 13/14 |
| UNCERTAIN (separation set) | 9/100 | 6/86 | 4/40 | 3/32 |

Held-out confusion (requested → decided):
- ply → ply 21, ply → plys 4, ply → UNC 2;
- plys → plys 13, plys → UNC 2;
- plyz → plys 8, plyz → ply 2, plyz → plyz 1, plyz → UNC 4;
- every plyː render → ply (6/6; 12/12 on dev).

All FAs and the FR fall on occurrences that the speech stream had **pre-declared** labelUncertain: unstressed [ply]
requests where its own DSP measure also found frication. The verifier hears the same hiss. This is label noise of the
render, not an established verifier error, but it is not proven either way without listening.

The hiss is not only phrase-final. In GS-COMPARE-2-RETRY, « le plus petit », mid-phrase before a consonant, there was
80 ms of hiss on a [ply] request.

[plyz] is not separable: 2/42 decided plyz on dev, 1/15 on held-out. Requests for plyz before a consonant or a pause are
mapped to [plys] by rule. Liaison stays human-routed.

### Gate verdict given to the coordinator

Criterion: FA ≤ 5 %, FR ≤ 10 % on held-out, with uncertain cases routed to humans.

| Reading | Result |
|---|---|
| Strict, all held-out labels | NO-GO (FA 12.5 %) |
| Excluding the pre-declared labelUncertain | GO on point estimates (0/18, 0/14), but n is too small to prove the bounds |
| Challenge dev + held-out, excluding labelUncertain (neither used for tuning) | FA 0/66 (95 % upper bound ≈ 5.4 %), FR 0/52 (≈ 6.8 %) |

The coordinator accepted a CONDITIONAL GO for selective regeneration, with these conditions:
- phrase-final [ply] is rendered as plyː;
- no [plyz] before a consonant or pause;
- every candidate is re-evaluated by full QA and the « plus » verifier;
- UNCERTAIN, [plyz] and liaison go to humans.

## 5. Reproduction of the owner's 08 export

Export file sha a62edbfb…. 54 unique sha (55 decisions), all sha verified, and the current status equals the 08
status for all of them. Output: `docs/v2-phase08.2/plusverify/reproduce-08-export.{json,md}`.

- **20 files the owner sent back for regeneration over « plus »:**
  - the verifier gives FAIL on 19 and UNCERTAIN on 1 (occurrences: 20 FAIL, 2 UNCERTAIN);
  - the old checker, with routing off, had a « plus » finding on only 3 of them;
  - some of these files are part of the dev split.
- **17 accepted files that contain « plus »:**
  - occurrences: 16 PASS, 4 UNCERTAIN, 3 FAIL;
  - the 3 FAILs are COMPARE-1-INTRO ×2 and COMPARE-3-RETRY #0, measured [ply] in « plus de place » / « plus que »;
  - these are possible owner inconsistencies, so they are put to the owner on the review page (section « Décisions à
    confirmer »), not decided by the agent.

## 6. QA state model (separate fields; `plus-batch-decisions.jsonl`)

| Field | Meaning |
|---|---|
| `linguisticExpectation` | source of the expected form (owner-stated class, interim; or lingref) |
| `intendedPhonemesVerified` | the requested phonemes equal the expectation (from the generation manifest; null if unknown) |
| `audioGenerated` | the file exists and its sha256 was verified |
| `acousticPlus` | PASS / FAIL / UNCERTAIN from the verifier |
| `humanReview` | owner decisions found by sha256, or « not reviewed » |
| `productionApproved` | always false here |

An AUTO_PASS or acoustic PASS is never a human approval.

## 7. Batch re-decision with the verifier

The proposed status is stored in a separate field (`whatIfStatus`). The 08.1 results are **not** modified.

The verifier ran on 249 files that contain « plus » (235 library unique sha + 14 candidates), 305 occurrences.

A HUMAN_REVIEW_REQUIRED item may become AUTO_PASS only if:
- its routing was « plus »-only;
- every occurrence was acoustically PASS;
- no occurrence is in a liaison context (before a vowel, [plyz] expected or decided);
- no other unreliable category remains.

| Of the 3,839 HRR items | Count | Reason |
|---|---|---|
| unchanged: no « plus » | 3,606 | verifier not applicable |
| unchanged | 115 | other review findings remain |
| unchanged | 16 | « plus » UNCERTAIN |
| unchanged | 1 | liaison / [plyz] context (never automated) |
| → AUTO_PASS (proposed) | 16 | rule above |
| → AUTO_FAIL (proposed, means regeneration) | 85 | « plus » FAIL (see below) |

The 85 FAILs:
- 74 × [ply] where quantity « plus de » expects [plys];
- 4 × [ply] in « en plus »;
- 9 × [plys] in a degree context (« du plus court », « plus grande »);
- 3 × [plys] in « ne … plus »;
- 1 × lingref [plyz].

The expected forms come from **interim** classes derived from the owner's comments (`teka_audio_qa/pluscontext.py`):
- Q → [plys]: plus de, plus que, end of group, en plus;
- A → [ply]: degree before an adjective;
- N → [ply]: « ne … plus ».

These classes are not an owner-validated inventory.

A classifier fix after the held-out evaluation took clause boundaries from the lingref pauses (« un de plus. »,
« le plus ? »). It is post hoc. It changed **no labelled case** (diff 0 files), only batch expectations.

### 7b. Rerun on the speech per-occurrence policy (replaces the interim classes)

Policy: teka-plus-policy/2026.12.10-p082.1 (policy file sha a37259b4…, inventory sha 9a50e9c1…). All 305 batch occurrences
matched the inventory. Output: `…/verifier/plus-batch-policy/` and `docs/v2-phase08.2/plusverify/plus-batch-policy-summary.json`.

Rules:
- The most recent owner decision on a sha256 is the current one. Every decision is kept in the history; no
  cross-export conflict exists among the 117 decided sha.
- A current refusal sends the file to regeneration. It is never an owner question and never AUTO_PASS.
- An owner question exists only where the current decision is « accepted », the file was requested with another form
  than the policy, and the measurement does not PASS against the policy. That gives 4 sha = 5 COMPARE files.

| Of the 3,839 HRR items | Policy run | Interim run |
|---|---:|---:|
| no « plus » | 3,606 | 3,606 |
| other review findings remain | 116 | 115 |
| → AUTO_FAIL: « plus » FAIL | 63 | 85 |
| → AUTO_FAIL: owner refused this exact sha | 21 | — |
| → AUTO_PASS (proposed) | 16 | 16 |
| « plus » UNCERTAIN | 15 | 16 |
| owner question | 1 | — |
| liaison / [plyz] | 1 | 1 |

Occurrences:
- 79 × [ply] heard where [plys] is expected, 12 × [plys] where [ply] is expected.
- 4 interim classes differed from the policy: « de plus en plus » ×2, « en plus petite », « le plus au poussin ».

The regeneration list for speech is `…/verifier/plus-batch-policy/regen-delta.json`: 86 unique sha (60 « plus » FAIL +
26 owner-refused). Owner-accepted files and owner questions are excluded.

## 8. Generalisation (tous, fils, sens, est, six/dix, liaisons, glides)

Only one probe was attempted: the presence of a final [s]/[z] (six, dix, obligatory [z] liaison), using the untuned
« plus » detector on synthetic labels (`scripts/final_sz_probe.py`).

| | Missing consonant detected | FA | FR | Uncertain |
|---|---|---|---|---|
| DEV, 24 renders | 9/12 | 1/12 | 0/12 | — |
| HELD-OUT, once, ledger `finalsz/1`, 42 renders | 17/21 | 1/21 | 1/21 | 4/42 |

It is not deployed, and no status moves. Details are in `MANUAL-REVIEW-REDUCTION.md` §2.

The other categories were not attempted, and they stay routed to humans: tous, fils, sens, est, [n]/[t] liaisons, glides,
and the other final consonants of numbers.

## 9. Review page

The review page is the focused French page at `http://127.0.0.1:4399/verification.html`, with `comparaison.html` for 46
challenge before/after pairs.

Built by `tools/audio-qa/scripts/build_site_082.py`; server: `tools/audio-prep/listening/start-listening-082.sh`.

The 4,478 files of the 08 site are copied and verified byte-identical. 179 files are shown. 33 were already decided
(same sha256): they are shown read-only and never asked again.

The export schema is `teka-v2-listening-082-decisions/1` (same family as 07-B…08).

Checks with `tools/audio-prep/listening/check-site-082.mjs`:
- WebKit 19/19 and Brave 19/19 (`docs/v2-phase08.2/site-checks/`);
- functional only, no listening.

## 9b. Verifier version used by the speech stream, and the pinned copy

Regeneration attempt 1 ran `plus_check.sh` from the **live** verifier worktree, at fe671da; speech recorded
`verifierCommit fe671da…`. Attempt 2 was recorded at bd23d5b.

The verifier runtime files are byte-identical at aeb82d9, fe671da, bd23d5b and 2b960dd. The command

    git diff --stat aeb82d9 fe671da -- tools/audio-qa/teka_audio_qa tools/audio-qa/config \
      tools/audio-qa/scripts/{plus_check.sh,plus_challenge.py,plus_verify.py,run-toolbox.sh,expect_batch.py}

prints nothing, and the same holds from fe671da to HEAD. The commits in between changed only `build_site_082.py`,
`final_sz_probe.py`, `plus_batch.py` and documentation.

Pinned read-only copy for attempt 2, the delta and later runs:
- Location: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/verifier/pinned-aeb82d9/`.
- Made with `git archive aeb82d9 tools/audio-qa tools/audio-prep content/v2`. `run-toolbox.sh` mounts
  tools/audio-prep and content/v2, so both are included.
- Integrity: `SHA256SUMS` (557 files; sha of the list 61c2c800…) and `PINNED.txt`. The folder is `chmod -R a-w`.
- Smoke test: on 6 challenge renders the pinned copy gives decisions identical to the live worktree (exit 0).
- Without `.git`, the receipt's `head=` field is empty; `PINNED.txt` and `SHA256SUMS` are the provenance.
- Not inside the copy: the models (`/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models`) and the docker image
  `teka-audio-prep:07b`.

Independent cross-check of attempt 1, using my commit ea38698 and recomputing from raw audio:
- Sample: random 20 % (seed 20261218) plus COMPARE-2-RETRY, 42 renders.
- Full QA status: 42/42 agree.
- « plus »: 24/24 renders agree (30 occurrences). Record: `docs/v2-phase08.2/crosscheck/regen-a1-crosscheck.json`.

Midply probe (99 renders): frication inside the aligned [y] is caught.
- COMPARE-2-RETRY with bare ply: 3/3 FAIL, 70–80 ms of frication. The speech DSP, which starts at the end of [y],
  reported 0 ms.
- plyː and plˌy: 66/66 decided [ply].
- Record: `docs/v2-phase08.2/crosscheck/midply-plus-check.json`.

## 9c. Post-hoc check after the pluscontext change (ad97c57)

`pluscontext.py` changed after the plusverify/1 held-out run: clause boundaries are now taken from the lingref pauses.
The owner-label held-out was re-run with the current code, after a fast-forward to fea37c7:
- the evaluation is recorded under its own ledger key, `plusverify/1-posthoc-pluscontext-ad97c57`, marked post-hoc;
- the original plusverify/1 record stays the held-out result;
- the rebuilt `cases.jsonl` is byte-identical to the previous one.

| Check | Result |
|---|---|
| Rows | 55 / 55 |
| Fields compared | heard, notHeard, tier, expected, decided, verdict |
| Differences | **0** |
| Metrics | byte-equal to the original |

Record: `docs/v2-phase08.2/plusverify/heldout-posthoc-pluscontext.json`.

The first comparison listed 12 « verdict » differences, all on synthetic swap rows. They were an artefact: `metrics()`
re-states those verdicts in place, and the original record was saved after that step. The comparison was recomputed on the
same rows, and the code order is fixed. The first list is kept in the record.

## 9d. Model identities (no commit pins them)

The models and the Python environment live outside Git, in `/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models`.
Their identity is recorded in `docs/v2-phase08.2/MODEL-IDENTITIES.json`:
- sha256 of every file under `whisper/` and `wavlm-fr-phoneme/`;
- sha256 of the venv's `pip freeze`, plus the freeze itself.

Any change to these invalidates every measurement and evaluation in this document.

## 10. Not verified

- No human listening by any agent. Every result is a self-evaluation; no fresh-context reviewer has run.
- Real-label n is small (31 + 31 occurrences), and the confidence intervals are wide.
- Synthetic labels are requested forms, not proof of the audio.
- Expected forms in the batch are interim classes, not an owner-validated inventory.
- The 16 proposed AUTO_PASS and 85 AUTO_FAIL were not applied.
- The generalisation of §8 was not done.
- Residual risk, not separable: [plyz] realised where [plys] is expected passes as [plys] outside vowel contexts (a voiced
  sibilant is mapped to [plys] by rule). Only vowel contexts are human-routed. Held-out FA upper bounds: 37 % on owner
  labels (0/8) and 32 % on the challenge (3/24). The proposed AUTO_PASS are not proof of safety.
- The stable CLI (`tools/audio-qa/scripts/plus_check.sh`, commit aeb82d9) was smoke-tested on 6 challenge renders only.
