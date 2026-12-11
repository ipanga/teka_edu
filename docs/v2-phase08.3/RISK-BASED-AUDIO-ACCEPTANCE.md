# Phase 08.3: risk-based audio acceptance (classification + sampling PROPOSAL)

Status: written by the review stream (developing agent). **Not independent. No agent listened to any audio.**
Revision 2 (2026-12-10): applies independent review #2 (`phase083/review-independent-2/FINDINGS.md`: MAJOR-1,
MINOR-1…5, NOTES 1, 2, 3, 5) and integrates the speech-stream outputs (adoption, routing fixes, ledger /5).
Revision 3 (2026-12-10): applies independent review #3 (`phase083/review-independent-3/FINDINGS.md`: MAJOR-A, MAJOR-B,
MINOR-A…D, NOTES 1, 4): evaluator v2, definitive-draw registry, explicit ledger. Population, frames and preview draw
are unchanged (same sha256).
Revision 4 (2026-12-10): applies independent review #4 (`phase083/review-independent-4/FINDINGS.md`: MINOR-1…6,
NOTES 1–3). Classifier 1.3.0 sends B-PLUS to full listening; **freeze v3** (new population, frames and preview draw);
ledger rule by freeze-time import ids; merged, named adjudication; per-decision listener stamp on the page; registry
keyed on frame content.
Revision 6 (2026-12-10): applies independent review #7 (`phase083/review-independent-7/FINDINGS.md`: M1, m1, m2, N-e,
N-f): reflog search, owner-held draw anchor required for a definitive evaluation, strict decision stamps, ledger
lookup by sha256 in this repository, manifest rebuild. Freeze v3, population, frames and preview draw unchanged.
Revision 5 (2026-12-10): applies independent review #5 (`phase083/review-independent-5/FINDINGS.md`: MINOR-R5-1…3,
N1…N4) and the coordinator's portability fix. The draw script commits its own registry entry before the manifest exists
and supports a pre-registered phrase hash; the ledger rule matches freeze-time records one for one; qualified
acceptance is bound to the named reviewer; manifests store repo-relative paths. Population, frames and the drawn rows
are unchanged; only the preview manifest bytes changed (relative `freezeRecord`).
- The classification routes files; it is not a verdict on any recording.
- The sampling plan is a **PROPOSAL** for the owner **and** a qualified French reviewer. It is not approved, it is not
  applied, and it changes no file's state.
- **No definitive sample exists.** The frames are frozen; the definitive draw needs a phrase that the owner types when
  approving the plan (§3e). The listening page currently uses a **PREVIEW draw** (public phrase
  « apercu-non-definitif »), labelled PREVIEW everywhere. A preview draw is **not the sample** and never counts.
- **A sample never proves that every recording is correct.** It bounds the defect count of a group with a stated
  confidence. Files that were not drawn have never been listened to.
- Production stays disabled. Nothing was published, deployed or activated.

MEASURED = computed now from files and exports. PROJECTED = depends on future listening, decisions or regeneration.

## 1. Population (MEASURED, nothing dropped)

| Part | Items (lesson slot or version) | Distinct files (sha256) |
|---|---:|---:|
| Current versions referenced by the 318 lesson editions (`lessons-318.json`) | 4,710 | 4,431 |
| Bound 08.2 regenerated versions (`regen-combined-r3/bind/binding.json`) | 225 | 217 |
| Adopted owner-accepted test renders (speech stream, `phase083/speech/adoption/adoption.json`) | 37 | 37 |
| **Population** | **4,972** | **4,685** |

- Every current reference matches the 08.1 re-decided results (`results.json`): same id, same sha256 (0 mismatches).
- Every population file was re-hashed from disk; all 4,685 match their declared sha256. Durations come from the WAV
  header or ffprobe (MP3); none is missing.
- **Adoption (speech stream).** 37 renders that the owner accepted in the 08.2 comparison were adopted byte-identical
  as new versions (C1…C5 all hold; never re-encoded; `productionApproved` stays false). They are in the population as
  kind `adopted`, category C, with the owner's « accepter » on those exact bytes: **they count as decided** and are
  never asked again. The version they replace (and any bound regenerated version of the same slot) stays in the
  population with `C.superseded_by_adopted`. One adoption (`MED2-PILOT-VOICE-GS-COMPARE-1-POS@3`) is in a byte-pinned
  pilot lesson: it is listed but **not bindable** without an owner-authorized new edition, so it does not replace the
  current version.
- **Routing fixes (speech stream).** `MED2-P04-VOICE-MS-0924-2-RETRY@2` and `MED2-P04-VOICE-PS-0915-3-HELP@3` go from
  AUTO_PASS to FOCUSED_REVIEW (`routing-fixes.json`); both are C regardless.
- **Owner decisions**: ledger `/5` of the speech worktree (07-A … 08, and the 08.2 comparison import) plus the
  2026-12-10 12:04 export. The ledger is passed **explicitly** (`risk_population.py --ledger <path>`, required, recorded
  in `inputs.json`); there is no default and no fallback, and the builder prints a warning naming the ledger, its
  schema and its last imports (review #3 MINOR-D). Revision 4 rebuilt it with classifier 1.3.0:
  `population.jsonl` `64b2993b…de92` (same 4,972 items and 4,685 files; only categories changed).
- A superseded version **stays in the population**. It ships only if its replacement is refused and it is then
  listened as a fallback.
- **Out of population, listed, not dropped** (`out-of-population.json`, 21 rows): 16 08.1 `candidate-07d1` renders
  that no edition references; 4 regenerated COMPARE candidates of 2026-09-03 GS that are not bound (byte-pinned
  lesson); 1 slot (`MED2-JAN-V-MS-0118-1-RETRY`) whose regeneration failed on every attempt (its current version is
  in the population as C). The new speech-stream test renders (COMPARE candidates, [plyː] samples, name references)
  are not population files; they are listened on the reference pages and decided on their exact bytes.

## 2. Categories and classifier

Code: `tools/audio-qa/teka_audio_qa/risk.py`, version `teka-risk-classifier/1.3.0 (p083, 2026-12-10)`.
- Pure and deterministic; reads no audio.
- Tests: `tools/audio-qa/tests/test_risk_acceptance.py` (53 tests; all pass on this machine; the evidence-dependent ones are skipped when the evidence folder is absent). **Exact command** (system Python 3.9;
  run from `tools/audio-qa`):

  ```
  cd tools/audio-qa && python3 -m unittest tests.test_risk_acceptance
  ```

  Do not use `discover` with the system Python: it also imports `test_plusverify`, which needs numpy (NOTE 5).
- Every item gets **exactly one** category. Precedence is **D > C > B > A**. Every item keeps its full reason list.
- **One category per file (1.2.0).** The same bytes can serve several slots (a generic « Bravo ! » used in an
  articulation activity and in ordinary activities). Every slot of a file takes the highest category among its slots
  (reason `<cat>.same_bytes_as:<key>`): 158 items, 4 files. Without this, those 4 files were in D-FULL and in an A/B
  frame at the same time (found on the 1.1.0 rebuild; fixed before any definitive draw).
- **« plus » all-PASS files go to full listening (1.3.0, review #4 MINOR-1, coordinator decision).** Reason
  `C.plus:known_cause`: the « plus » cause is known, with **17 pre-freeze owner refusals of the same form** (8
  acceptances) on decided population files. A c = 0 sample would very likely have missed it: with 1, 2, 4 or 7
  defective files in the 71-file group, stage 1 (37 files) passes with probability 48 %, 23 %, 4.8 % and 0.4 %. The
  B-PLUS group is now empty; `B.plus_pass` is kept as a cause code. Cost: 71 files in full instead of 37 (+34).

| Cat. | Meaning | Signals (reason codes) | Listening |
|---|---|---|---|
| **D** | pedagogically critical sound | sound-registry category phoneme / letter_name / syllable / onomatopoeia / minimal_pair / vocabulary; registry flags listening_required, needs_sound_asset, tts_phoneme_standin, tts_real_sound_standin; 08.1 `soundSensitive`; findings imitation / soft_word / phoneme_slot; letter_name; lingref onomatopoeia / oral syllables; LR-LETTER-NAME; **every role** (intro, prompt, help, retry, positive) of a scored activity (listen_and_choose, sort_by_group, order_sequence) whose objective is LAN.PHON, LAN.LET or ART.SND (`D.scored_sound_id:*`, 1.1.0, MAJOR-1); **every LAN.ARTIC clip** (`D.articulation:*`, 1.1.0, MAJOR-1) | **always full**, by a qualified listener |
| **C** | regenerated, superseded, adopted, rejected, ambiguous or uncertain | « plus » with every occurrence PASS (known cause, 1.3.0, `C.plus:known_cause`); bound regenerated version; superseded by a regeneration or an adoption; adopted owner-accepted render; regeneration failed on every attempt; owner refuser / a_regenerer / a_corriger on these exact bytes; QA AUTO_FAIL; any critical finding; « plus » FAIL / UNCERTAIN / owner question / liaison context / never verified; **conflicting « plus » evidence**: an LR-PLUS phone_added or phone_substituted finding while the verifier says PASS (`C.plus:conflicting_evidence`, 1.1.0, MINOR-1); phone gap on a name form | **always full** (or replaced) |
| **B** | context-sensitive pronunciation | number; liaison obligatory / normative / forbidden; recurring names without phone gap; phone mismatch at a liaison junction; other lingref-sensitive words | group sampling (proposal) |
| **A** | ordinary narration | none of the above: AUTO_PASS / no finding; recogniser doubts only; prosody / signal only | group sampling (proposal) |

Design notes:
- An **accepted** owner decision does not lower a category (`info.owner:accepter`); those bytes are never asked again.
- An original that the owner refused inside an A/B comparison is C (`C.owner:refuser`): a preference against that
  file, not necessarily a « plus » defect label.
- A regenerated version never inherits any acceptance.
- The review #2 cited examples are unit-tested against the rebuilt population: `MED2-OCT-V-GS-1022-1-RETRY@1`,
  `1022-2-HELP/POS/RETRY@1`, `1016-1-PROMPT@1`, `1022-3-PROMPT@1`, `MED2-DEC-V-GS-1215-3-PROMPT@1` are D;
  `MED2-OCT-V-PS-1009-3-INTRO@1`, `MED2-JAN-V-GS-0112-1-PROMPT@1` and `MED2-P04-VOICE-GS-0910-A2-INTRO@1` are C with
  `C.plus:conflicting_evidence`.

### 2a. MEASURED counts per category (classifier 1.3.0)

| Category | Items | Distinct files | items: current | items: bound regen | items: adopted |
|---|---:|---:|---:|---:|---:|
| D pedagogically critical | 975 | 749 | 910 | 65 | 0 |
| C regenerated / adopted / rejected / uncertain / « plus » | 592 | 577 | 395 | 160 | 37 |
| B context-sensitive | 2,119 | 2,100 | 2,119 | 0 | 0 |
| A ordinary narration | 1,286 | 1,259 | 1,286 | 0 | 0 |
| **total** | **4,972** | **4,685** | 4,710 | 225 | 37 |

`sha256InSeveralCategories = 0`; 158 items are raised by shared bytes. Change against 1.2.0: 79 items (77 files) move
from B to C (`C.plus:known_cause`); D and A are unchanged. v1 (1.0.0) was D 609 / 592, C 482 / 469, B 2,346 / 2,224,
A 1,498 / 1,363.

Groups (items): D-FULL 975; C-FULL 592; B-NUM 849; B-LIA-OBL 653; B-LIA-FORB 245; B-LIA-MIS 187; B-NAME 181;
B-SENS 4; A-CLEAN 658; A-RECOG 417; A-SIGNAL 211; B-PLUS 0.

Reasons inside C (any reason, items; `counts.json → anyReasonByCategory.C`): « plus » known cause 207 (every one also
`B.plus_pass`; 128 of them carry another C reason as well); regenerated 160; superseded by a regeneration 129; name
phone gap 108; « plus » FAIL 82; superseded by an adoption 66; « plus » UNCERTAIN 40; AUTO_FAIL 39; adopted
owner-accepted render 37; owner refused 31; critical word substitution 25; owner « à regénérer » 20; « plus » liaison
context 10; critical many phone gaps 10; « plus » owner question 5; conflicting « plus » evidence 4; regeneration
failed on every attempt 1.

Owner decisions on exact bytes in the population (items): A accepted 2, B accepted 8, C accepted 51 (37 adopted),
C à regénérer 20, C refused 31.

**Owner decisions per cause** (MEASURED by review #4, `phase083/review-independent-4/cause_rates.out`, on the 111
population files decided before the freeze). « Non-accept » = refuser, à regénérer, à corriger, preferred or incertain.
The last column counts Sept–Jan frame files carrying the cause (v2 frames).

| Cause | Accepted | Non-accept | Sept–Jan frame files |
|---|---:|---:|---:|
| A.prosody_signal | 4 | 18 | 809 |
| A.recogniser_doubt | 13 | 34 | 1,487 |
| B.liaison_forbidden | 3 | 8 | 484 |
| B.liaison_mismatch | 4 | 20 | 673 |
| B.liaison_normative | 0 | 1 | 48 |
| B.liaison_obligatory | 3 | 21 | 791 |
| B.name | 3 | 4 | 415 |
| B.number | 8 | 24 | 859 |
| B.plus_pass | 8 | 17 | 71 |
| B.sensitive_word | 1 | 5 | 59 |

The decided files were listened to because they were flagged, refused or compared. These rates are **not** estimates
for the undecided A/B frames. They show which causes the owner has already refused.

### 2b. MEASURED counts per grade and month (items)

| Month | Grade | A | B | C | D | total |
|---|---|---:|---:|---:|---:|---:|
| september | PS | 121 | 170 | 20 | 13 | 324 |
| september | MS | 120 | 175 | 39 | 2 | 336 |
| september | GS | 104 | 174 | 66 | 0 | 344 |
| october | PS | 123 | 119 | 35 | 66 | 343 |
| october | MS | 72 | 178 | 34 | 55 | 339 |
| october | GS | 53 | 140 | 34 | 117 | 344 |
| november | PS | 120 | 84 | 18 | 98 | 320 |
| november | MS | 68 | 154 | 44 | 77 | 343 |
| november | GS | 55 | 147 | 47 | 101 | 350 |
| december | PS | 123 | 101 | 22 | 80 | 326 |
| december | MS | 75 | 155 | 58 | 66 | 354 |
| december | GS | 52 | 157 | 60 | 88 | 357 |
| january | PS | 90 | 116 | 10 | 69 | 285 |
| january | MS | 53 | 127 | 53 | 74 | 307 |
| january | GS | 57 | 122 | 52 | 69 | 300 |

Totals: PS A 577, B 590, C 105, D 326; MS A 388, B 789, C 228, D 274; GS A 321, B 740, C 259, D 375.
September has few D items because its lessons carry few sound-identification objectives.

## 3. Sampling protocol for A and B (PROPOSAL, not approved)

### 3a. Preconditions (all required before any sample can count)
1. The technical checks have run on the exact files (08.1 QA, the 08.2 « plus » verifier, request verification where
   the speech adapter provides it).
2. The listener is calibrated on the reference sets of the speech stream ([plyː], names, COMPARE pairs).
3. The owner **and** a qualified French reviewer approve, in writing: the groups; p0, alpha and c; the seed procedure;
   the « accepted by sampling » state and its wording; the escalation rule.
4. The owner types the **draw phrase** (§3e) at that approval. Only then is the definitive draw made.
5. Listener identity, role and device are recorded in every export (the page enforces fields, not identity).

### 3b. Groups (defined by first matching reason; not fully homogeneous)
- An item belongs to the **first** group whose reason it carries, in the order below. A file shared by several slots
  is assigned once. Groups are therefore **routing groups, not homogeneous failure modes** (MINOR-5): a file in
  B-NUM can also carry liaison and name reasons. Measured overlaps (items): **B-NUM** carries 240 liaison mismatches,
  145 obligatory and 132 forbidden liaisons, 96 name forms; **B-LIA-OBL** carries 164 liaison mismatches, 106
  forbidden liaisons and 86 name forms; B-LIA-FORB 74 mismatches and 20 names; B-LIA-MIS 30 names. This is why
  escalation (§3f) goes to **every group carrying the cause**, not only the group where the defect was heard.
- **Voice**: every population file is the same siwis checkpoint (`piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`),
  lengthScale per grade (PS 1.28, MS 1.15, GS 1.10). Versions recorded at freeze: §3e.
- Grade and batch are **not** split into separate groups (it would multiply stage-1 samples by about 2.3). Pooling
  across grade and batch is an **assumption**, argued from the mechanism, not proven.

| Order | Group | Rule family |
|---:|---|---|
| 1 | B-PLUS | « plus » all PASS: **empty since 1.3.0** (full listening, C) |
| 2 | B-NUM | numbers / ordinals |
| 3 | B-LIA-OBL | obligatory / normative liaison |
| 4 | B-LIA-FORB | forbidden liaison |
| 5 | B-LIA-MIS | phone mismatch at a liaison junction |
| 6 | B-NAME | recurring names, no phone gap |
| 7 | B-SENS | other lingref-sensitive words |
| 8 | A-RECOG | recogniser doubts only |
| 9 | A-SIGNAL | prosody / signal only |
| 10 | A-CLEAN | AUTO_PASS / no finding |

### 3c. Frames
For each group, the frame is the distinct sha256 of items that are category A/B, not superseded and not decided by the
owner. Owner-decided bytes are listed apart (`ownerDecidedExcluded`) and never counted as draws. No file is excluded
for being difficult. Two frame sets (v3): `sept-jan` 3,349 files, k = 9; `pilot-0901-0911` 335 files, k = 8 (lessons
dated 2026-09-01 … 2026-09-11; it had no B-PLUS file, so it is unchanged).

### 3d. Statistics (`tools/audio-qa/teka_audio_qa/acceptance.py`, unit-tested on known values)

Zero-acceptance (c = 0) plan per group, exact hypergeometric: the group "exceeds p0" when it holds D0 = ⌊p0·N⌋ + 1 or
more defective files; n is the smallest sample with P(X = 0 | N, D0, n) ≤ alpha. Proposal: p0 = 5 %, alpha = 5 %.
Reference values (all unit-tested): rule of 59; p0 3 % → 99; p0 1 % → 299; c = 1 → 93; c = 2 → 124; Clopper–Pearson
0/10 → 25.89 %; hypergeometric N = 100 → n = 39 (0/39 → D ≤ 5); Šidák(0.05, 10) = 0.0051162.

Per-group versus familywise confidence (NOTE 1):
- **Stage 1 (per group).** Each statement holds at 95 % for its own group. Over all groups at once, the chance that at
  least one group is wrongly accepted is, nominally, 1 − 0.95^k: **37.0 %** for Sept–Jan (k = 9) and **33.7 %** for
  the pilot (k = 8). With the exact achieved per-group risks (each a little below 5 %; census groups contribute 0)
  the familywise risk is at most **33.0 %** for Sept–Jan (B-SENS is a census) and **19.7 %** for the pilot (A-SIGNAL,
  B-LIA-MIS and B-NAME are censuses). **Stage 1 alone does not give 95 % confidence for all groups together.**
- **Stage 2 (simultaneous).** Šidák per-group risk 1 − 0.95^(1/k) (k = 9 → 0.57 %): all groups' statements hold
  together at ≥ 95 % (independent draws). Bonferroni (0.5 %) would need a few more files.
- Stage 2 extends stage 1: both are prefixes of the same random order.

**Sept–Jan frame set** (MEASURED sizes; bounds valid only if the listened sample has 0 defects):

| Group | N | D0 | Stage 1 n | 0 found → with 95 % confidence, at most … defective (per group) | CP upper (∞ pop.) | Stage 2 n | 0 found → at most … (95 % simultaneous) |
|---|---:|---:|---:|---|---:|---:|---|
| A-CLEAN | 646 | 33 | 55 | 32 (5.0 %) | 5.3 % | 92 | 32 |
| A-RECOG | 409 | 21 | 54 | 20 (4.9 %) | 5.4 % | 88 | 20 |
| A-SIGNAL | 202 | 11 | 47 | 10 (5.0 %) | 6.2 % | 74 | 10 |
| B-LIA-FORB | 244 | 13 | 49 | 12 (4.9 %) | 5.9 % | 79 | 12 |
| B-LIA-MIS | 181 | 10 | 46 | 9 (5.0 %) | 6.3 % | 72 | 9 |
| B-LIA-OBL | 647 | 33 | 55 | 32 (4.9 %) | 5.3 % | 92 | 32 |
| B-NAME | 179 | 9 | 50 | 8 (4.5 %) | 5.8 % | 77 | 8 |
| B-NUM | 837 | 42 | 57 | 41 (4.9 %) | 5.1 % | 95 | 41 |
| B-SENS | 4 | 1 | 4 (census) | 0 | — | 4 | 0 |
| **total** | **3,349** | | **417** | | | **673** | |

(v2 rev 1 had B-PLUS 71 files, stage 1 37, stage 2 51; totals 3,420 / 454 / 736.)

Wording (MINOR-4): if the 57 drawn B-NUM files all pass, then **with 95 % confidence, at most 41 of the 837 B-NUM files
are defective**. It does not say that the defect rate is 5 %, nor that any undrawn file is correct; up to 41 defective
files may remain unheard. That is what « accepted by sampling » means.

**Pilot frame set** (groups restricted to 2026-09-01 … 11; small groups approach a census):

| Group | N | Stage 1 n | 0 found → with 95 % confidence at most | Stage 2 n |
|---|---:|---:|---|---:|
| A-CLEAN | 87 | 39 | 4 | 55 |
| A-RECOG | 43 | 27 | 2 | 35 |
| A-SIGNAL | 17 | 17 (census) | 0 | 17 |
| B-LIA-FORB | 20 | 16 | 1 | 18 |
| B-LIA-MIS | 14 | 14 (census) | 0 | 14 |
| B-LIA-OBL | 80 | 36 | 4 | 50 |
| B-NAME | 9 | 9 (census) | 0 | 9 |
| B-NUM | 65 | 34 | 3 | 46 |
| **total** | **335** | **192** | | **244** |

### 3e. Freeze (v3) and draws

Freeze record `docs/v2-phase08.3/sampling/freeze-v3.json` (schema `teka-p083-acceptance-freeze/3`), committed
(115af64) **before any draw**:
- population `population.jsonl` sha256 `64b2993b56d94eb575a99ba3dcc2ad21fa5e218255050aa033db502c9324de92`;
- frames `frames.json` sha256 `6cf89813768bde56df09a5e64a62b398b107f8ed9844f23795e5907e6ef3d44a`;
- **frame content digest** (review #4 MINOR-5; frame set → group → sorted member sha256 only)
  `a6933739797615b665770960cf38e2664b6129ac3634031b1f6a38364c8cc94b`;
- **ledger at freeze** (review #4 MINOR-1): path, sha256 (`6de79c16fdaba3ef…`), schema and import ids
  `07A-2026-12-08`, `07B-2026-12-08`, `07B1-2026-12-08`, `07C-2026-12-09`, `08-2026-12-10`, `082-comparaison-2026-12-10`;
- **versions** (NOTE 3): sha256 and version of `voice-profiles.json` (teka-v2-voice-profiles/1), `lexicon.json`
  (teka-lexicon/2026.12.10-p082.1), `pronunciation-rules.json` (teka-rules/2026.12.10-p082.3), `plus-policy.json`
  (teka-plus-policy/2026.12.10-p082.1), liaison scopes, pauses, prosody presets, real sounds and « plus » owner
  statements; git tree ids of the adapter (`tools/audio-prep/teka_audio`) and of the QA package; the voice of every
  population file (all `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`). Any change voids the frame.

Seed (MINOR-3): `sha256("teka-p083-acceptance/2|" + framesSha256 + "|" + ownerPhrase)`. The owner phrase is typed by
the owner when approving the plan, **after** the freeze, so nobody else can know or choose the seed before then.
`acceptance_sample.py draw --mode definitive` refuses: without a phrase; with a phrase shorter than 8 characters; with
the preview phrase; **with `--allow-uncommitted`**; if the freeze record is not v3 or not committed unchanged in HEAD;
if the frames or `population.jsonl` changed since the freeze (populationSha256 check, NOTE 2); and **if a definitive
draw for the same frame content is recorded in the registry** `docs/v2-phase08.3/sampling/definitive-draws.json`
(HEAD, or any earlier commit found with `git log --all -S drawn:<framesContentDigest>`), whatever `--out` or the
freeze record is (review #3 MINOR-A; review #4 MINOR-5: a new freeze of identical frame content cannot re-roll the
draw). It also refuses if the registry is untracked, deleted, modified or has staged changes.

**The draw commits its own entry (review #5 MINOR-R5-1).** The definitive draw appends its entry (key
`drawn:<digest>`, frame content digest, frames sha256, repo-relative freeze record and commit, seed, phrase sha256,
manifest and its sha256, date) and **commits the registry file alone** (`git commit -- <registry>`) **before** it
writes the manifest. If that commit fails, the file is restored and nothing is drawn. Deleting the registry and
re-drawing in the same repository is refused while the earlier draw commit is reachable or still in the reflog
(`git log --all --reflog -S`, review #7 M1; unit-tested: delete without commit, delete and commit, `reset --hard`).
It is **not** refused after history rewriting once the reflog has expired, nor in a separate clone.

**Draw anchor (review #7 M1).** The definitive draw prints an « ANCRE DE TIRAGE »: the draw commit id, the manifest
sha256 and the phrase sha256. The owner records it **outside the repository, before anyone listens** (on paper, or in
the plan-approval comment of the owner export). A definitive evaluation **requires**
`--draw-anchor <draw commit>:<manifest sha256>` and refuses unless the commit is the one that first added the registry
entry and the sha256 is that of the manifest evaluated (unit-tested: a re-roll after `reset --hard`, reflog expiry and
gc is caught by the first draw's anchor).

**Recovery (review #7 N-f).** If the draw stops after committing its entry but before writing the manifest,
`acceptance_sample.py rebuild-manifest --record … --out … --owner-phrase "<phrase>"` regenerates it from the committed
entry (seed, freeze commit, date); it refuses if the phrase, seed, frames or rebuilt manifest sha256 differ from the
entry.

**Pre-registered phrase hash (recommended).** Before the draw, the owner can fix the phrase without revealing it:

```
python3 tools/audio-qa/scripts/acceptance_sample.py preregister --record docs/v2-phase08.3/sampling/freeze-v3.json \
  --preregister-phrase-sha <sha256 hex of the phrase>
```

The script commits a `preregistrations` entry (key `prereg:<digest>`, registry file only). One pre-registration per
frame content; the **first** committed one binds, even if later edited or deleted (it is read back from the commit
that first added it). The definitive draw then refuses a phrase that does not hash to it, and the evaluator checks
the manifest phrase against it.

**Limit (review #3 MINOR-A):** the phrase holder can compute, before announcing a phrase, which files any candidate
phrase would draw, and could pick a phrase that avoids a known-bad file. Mitigation: the owner **announces and records
the phrase before the draw** (for example as the comment of the plan-approval row in the owner export, timestamped and
imported into the ledger), the reviewer checks that the registry entry's phrase hash equals the recorded phrase, and
the phrase is chosen before anyone has listened to any A/B file of the frames.

**PREVIEW draw (not the sample).** `--mode preview` uses the public phrase « apercu-non-definitif » and writes
`sample-preview.json` (sha256 `5f229a2c349a4913b6dccbb1dce0896d9209c6ce32497a95428f72130d4fce64`, seed
`77046c35d9edad2d37482334bdafb3e9fd06af6290a76779c9617d94e4101bde`), marked `drawKind = "PREVIEW — NOT THE SAMPLE"`.
It exists only so that the page works now. The page, the workload and every export label it as a preview. Anyone can
recompute it, so it can never count for acceptance; the evaluator refuses to call a preview result a pass.

Superseded (kept for the record, never to be used):
- **v1** `docs/v2-phase08.3/sampling/freeze.json` (commit 2309bf5): seed derivable from the frames alone (MINOR-3),
  no versions recorded (NOTE 3), classifier 1.0.0. Evidence moved to `phase083/review/v1-superseded/`.
- **v2 rev 0** (commit a7d7beb, frames `894459379acfd186…`): classifier 1.1.0 left 4 shared files in D-FULL and in A/B
  frames. Only a preview draw was made. Evidence in `phase083/review/superseded-v2-rev0/`.
- **v2 rev 1** `docs/v2-phase08.3/sampling/freeze-v2.json` (commit 4203d7c, frames `5c5b935c…face3`, population
  `fe44f048…db28`, classifier 1.2.0), marked SUPERSEDED in the record: B-PLUS was sampled (review #4 MINOR-1). Only a
  preview draw was made. Evidence in `phase083/review/superseded-v2-rev1/`.

### 3f. Rules while listening, evaluation and escalation
- Every sampled file is listened to **in full** by a qualified francophone. The passage buttons help; they do not
  replace the full play. Every decision is exported with listener, role and device.
- Decisions: accepter, refuser, à regénérer, **incertain** (key I, MINOR-2). For acceptance, a drawn file without a
  decision **or** with « incertain » counts as a defect.
  - Only `accepter` and `correct` are accepts. **Every other value counts as a defect**, including « preferred » and
    « à corriger » (review #4 NOTE 1). The 08.2 blind comparison has 25 « preferred » records; none is on a
    population file today.
- **The page stamps every decision** (`decidedBy`, review #4 MINOR-3) with the listener and role at the moment it is
  made.
  - No decision is possible before a name and a role are given.
  - Once the page holds its own decisions, the name and role can no longer be changed on that page.
  - A fresh page that imports an export asks « c'est moi / quelqu'un d'autre ».
  - The evaluator uses the stamp, not the export header, so renaming a page cannot re-attribute decisions.
- **Playback evidence (Phase 09-A, independent review #8 BLOCKER-1).** A decision counts as listening only with
  recorded playback of those exact bytes: on the 09-A pages, coverage ≥ 95 % of the duration (or played to the end) in
  that page; in earlier exports and the ledger, `plays + passagePlays > 0`. An « accepter » without it is an
  **unplayed decision**: kept, attributed and reported, but the file stays **undecided** (never accepted, never
  « heard »). A refusal, « à regénérer » or « incertain » counts as a defect with or without playback (fail-closed).
  The 08.3 export of 2026-12-10T22:16 has 1,883 « accepter », of which **1,861 have no recorded playback**: none of
  them counts. Below, « heard » always means « decided with recorded playback ».
- No draw is skipped or replaced. A file that cannot be played is a failure of the plan.
- **Evaluator** (review #2 MINOR-2; review #3 MAJOR-A, MAJOR-B, MINOR-B; review #4 MINOR-1, 2, 4, 5, 6).
  - Script: `tools/audio-qa/scripts/acceptance_evaluate.py`.
  - Logic: `tools/audio-qa/teka_audio_qa/sample_eval.py`.
  - Unit-tested, including the reviewers' scenarios T0b, T4, T8, T9, T10, T12, N1c, N1e, N2b, N2c, N3b, N3c, L2, R5 and
    R6.

  ```
  python3 tools/audio-qa/scripts/acceptance_evaluate.py \
    --manifest <EV>/phase083/review/sampling-v3/sample-definitive.json \
    --export <teka-ecoute-083-….json> [--export …] \
    --ledger /Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/docs/v2-phase08.3/audio/decisions-ledger.json \
    [--adjudication <adjudication.json> … --qualified-reviewer "<exact name>" [--owner-may-adjudicate]] \
    [--qualified-role francophone] [--require-qualified-accept] [--cause <sha256>=<code>,…] \
    --frame-set sept-jan --stage 1 [--out result.json]
  ```

  1. **Redraw first.** The evaluator recomputes the draw from the frozen frames and plan and the manifest's phrase. It
     refuses any mismatch in:
     - mode vs phrase (a preview relabelled definitive is refused);
     - drawKind, seed, every (rank, stage, sha256) row, n1/n2;
     - the freeze-record commit (v3 only).

     For a definitive manifest it also requires exactly one entry in the committed registry for the manifest's frame
     content (review #4 MINOR-4), with:
     - the same seed, the same `phraseSha256` and the same `manifestSha256` (the manifest bytes);
     - the entry **unchanged since the commit that first added it**;
     - a working-tree registry equal to HEAD.

     Every evaluation lists all definitive draws in the committed registry (MINOR-5).
  2. **Per-listener decisions.**
     - Every decision is a record (listener, role, source). The source is the export sha256, the ledger import or the
       original source of a decision imported into a page. Nothing is collapsed by « latest wins ».
     - A file is accepted only if someone accepted it **and nobody** gave any other value. Order, ties or a missing
       `updatedAt` cannot hide a non-accept.
     - A non-accept is lifted only by an explicit adjudication record (`teka-p083-adjudication/1`: sha256, decision,
       reviewer, role, reason, date).
     - Review #4 MINOR-2: **all adjudication files are merged first**. Two different decisions on one file are a
       conflict and count as a defect, whatever the file order.
     - An adjudication record counts only if all of these hold:
       - the reviewer is named with `--qualified-reviewer` (exact name);
       - the role is listed by `--qualified-role` (default `francophone`);
       - the role is not `owner`, unless `--owner-may-adjudicate` is given explicitly;
       - the file has **at least one listening record**.
     - Every other adjudication record is ignored and printed with its reason. The sha256 of each adjudication file
       is recorded.
     - `--require-qualified-accept` requires that an acceptance be a decision **stamped** when it was made, with a
       qualified role **and** a listener named exactly by `--qualified-reviewer` (review #5 MINOR-R5-3; the evaluator
       refuses `--require-qualified-accept` without `--qualified-reviewer`). Imported claims, export headers, ledger
       rows and decisions restored from an unstamped export never qualify: a decision is stamped only if
       `stampedAtDecision` is exactly `true` (missing counts as unstamped, review #5 N2, review #7 m1).
  3. **Ledger** (review #4 MINOR-1, MINOR-6).
     - `--ledger <path>`, or an explicit `--no-ledger`, is required. The ledger sha256 is recorded.
     - Review #5 MINOR-R5-2, review #7 m2: the freeze-time ledger is the file whose sha256 is `ledgerAtFreeze.sha256`,
       looked up in order: the recorded path (file, then its git history), then this repository's
       `docs/v2-phase08.3/audio/decisions-ledger.json` (file, then its git history). If none matches, the evaluator
       refuses. The frozen frames and population stay in the evidence folder; if missing, the evaluator refuses cleanly.
     - A ledger record is « known at the freeze » only if both hold:
       - the **same record** (identical content) is in the freeze-time ledger, matched one for one;
       - it is not on a frame file (frames exclude owner-decided bytes).
     - Known records are dropped, and **every dropped record is printed** (sha256, decision, import).
     - Every other record counts: a later import, even with the same sha256 and decision as a pre-freeze record (L2),
       and a record **appended under a freeze-time import id** (R5-2, unit- and CLI-tested: it escalates).
     - If the ledger's sha256 differs from the freeze-time one, the evaluator refuses unless every freeze-time record
       (off the frames) is still present unchanged, i.e. the ledger only grew.
     - With ledger /5: 218 records are dropped (95 non-accepts: 51 on C population files, 44 on bytes outside the
       population). Nothing escalates.
     - **Without the rule** (MEASURED on the v3 frames, preview draw): Sept–Jan 8 of 9 groups escalate (2,703 of 3,349
       files); pilot 7 of 8 (248 of 335). On the v2 frames, review #4 measured Sept–Jan 9 of 10 (2,774 of 3,420) and
       pilot 7 of 8.
     - The rule is a decision for the owner and the reviewer. It treats the 51 pre-freeze refusals as the reason their
       files are C, not as evidence against the A/B frames.
  4. **c = 0 on exactly the drawn files** of each group, up to the requested stage. An undecided drawn file counts as
     a defect: it blocks its group and escalates nothing.
  5. **Any heard defect anywhere blocks** (MAJOR-A; « heard »: a non-accept decision of any listener; an adjudication
     needs at least one record WITH recorded playback). A heard defect on **any file of a group's frame**, drawn or not,
     fails that group and escalates it, whatever the source: pilot draw, other frame set, C/D full listening, or a
     ledger decision after the freeze.
  6. **Escalation by cause.**
     - For every heard defect in the population (C/D files included), every group whose frame holds a file carrying
       one of the defect's causes is escalated and blocked.
     - The causes are all A./B. routing reasons by default. A qualified reviewer may narrow them with
       `--cause <sha256>=…`.
     - Then the rule is fixed, the files are regenerated as new versions, and a fresh frame is frozen with a new owner
       phrase.
     - **Defects on bytes outside the population** (review #4 NOTE 3), such as speech-stream test renders like the
       `__ply` [plyː] samples, have no routing reasons and escalate nothing **unless** a cause is given.
       - A `__ply` refusal for hiss is a vocoder / signal defect and may affect any file of the same voice. The
         qualified reviewer should pass at least `--cause <sha256>=A.prosody_signal`, or every A./B. code if the
         hiss is judged voice-wide.
       - A [plyː] form refusal maps to `B.plus_pass`. Those files are now C and listened to in full.
  7. A preview manifest gives at best « WOULD PASS (preview) ».
  8. `--skip-git-checks` (tests only): every group reads « UNVERIFIED (git checks skipped) » and no group is accepted
     (review #5 N1).
  9. Repo paths in manifests and the registry are **repo-relative** and resolved against the repository; a path that
     does not resolve inside it is REFUSED, never a traceback (coordinator fix, review #5).
- Any change of voice, lexicon, rules, policy, adapter or file bytes **voids** earlier frames and acceptances.
- Files accepted by sampling keep `humanReview = "not reviewed"`; their state is « accepted by sampling (owner +
  reviewer decision, plan id, sample sha list) », never an individual approval and never `productionApproved`.

## 4. Deliverables and evidence

| What | Path |
|---|---|
| classifier, statistics, evaluator, tests | `tools/audio-qa/teka_audio_qa/{risk,acceptance,sample_eval}.py`, `tools/audio-qa/tests/test_risk_acceptance.py` |
| population builder | `tools/audio-qa/scripts/risk_population.py` |
| freeze / draw | `tools/audio-qa/scripts/acceptance_sample.py`, record `docs/v2-phase08.3/sampling/freeze-v3.json`, registry `docs/v2-phase08.3/sampling/definitive-draws.json` (no entry) |
| evaluator | `tools/audio-qa/scripts/acceptance_evaluate.py` |
| workload | `tools/audio-qa/scripts/listening_workload.py` |
| population evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/population/` |
| frames + preview draw | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/sampling-v3/` (frames.json, sample-preview.json, SHA256SUMS) |
| workload evidence | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/workload/workload.json` |

Inputs (sha256 in `counts.json → inputsSha256`): `lessons-318.json`; 08.2 `results.json`; `plus-batch-decisions.jsonl`;
`binding.json` and the five regen decision files; ledger `/5`
(`/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/docs/v2-phase08.3/audio/decisions-ledger.json`);
`phase083/speech/adoption/adoption.json`; `phase083/speech/routing-fixes/routing-fixes.json`; the 2026-12-10 12:04
owner export.

## 4a. Limits of the draw controls (review #7 M1)

A local git repository cannot prove the absence of a re-roll by history rewriting or in a separate clone. The control
is the owner-held draw anchor, recorded outside the repository before listening, and required by the evaluator for a
definitive draw. Correction (review #8 MINOR-3): until Phase 09-A the evaluator checked the anchor but did not record
it; it now writes `drawAnchor: {given, check}` in its result JSON and prints it. The anchor protects only if the owner
compares it with the copy kept outside the repository: the evaluator cannot tell a genuine owner anchor from one an
operator read off the first draw commit.

## 4b. Owner sign-off needed: the ledger rule is uneven across causes (review #5 N4)

The « plus » cause went to full listening (1.3.0) because of its pre-freeze refusals (17 non-accepts vs 8 accepts).
Other causes have **similar pre-freeze refusal ratios** but are still sampled: `B.number` 24 vs 8,
`B.liaison_obligatory` 21 vs 3, `A.recogniser_doubt` 34 vs 13 (§2a). The ledger rule drops those pre-freeze refusals
from the evaluation, so they do not escalate the sampled groups. **The owner and the qualified reviewer must either
approve this treatment in writing, or send those causes to full listening too.** Impact (MEASURED counts, hours at
51 s per file, v3 frames):

| Option | Sept–Jan files | Sept–Jan hours | Pilot files | Pilot hours |
|---|---:|---:|---:|---:|
| as frozen: C + D full + stage 1 | 1,430 | 20.3 h | 208 | 2.9 h |
| as frozen: C + D full + stage 2 | 1,686 | 23.9 h | 260 | 3.7 h |
| groups B-NUM, B-LIA-OBL, A-RECOG in full, rest stage 1 | 3,157 | 44.7 h | 299 | 4.2 h |
| same, rest stage 2 | 3,304 | 46.8 h | 317 | 4.5 h |
| every frame file carrying any of the 3 causes in full, rest stage 1 (≈, plans not recomputed) | ≈ 3,464 | ≈ 49.1 h | ≈ 303 | ≈ 4.3 h |
| everything in full | 4,362 | 61.8 h | 351 | 5.0 h |

Either change is a classifier / frame change: it needs a new freeze before any definitive draw.

## 5. Not verified / limits
- No agent listened. Every category comes from automatic results and metadata.
- **Defect rates per group are unknown.** If real rates are high, c = 0 samples fail and escalation leads back to full
  listening (≈ 62 h at 51 s for Sept–Jan).
- The cause table (§2a) counts owner decisions on files that were flagged or compared; it does not estimate the
  defect rates of the undecided A/B frames.
- Regenerated versions carry only their QA status and « plus » verdicts, not a full finding list; they are C or D.
- Pooling across grade and batch inside a group is an assumption; groups are first-match routing groups.
- The D definition (every role of scored LAN.PHON / LAN.LET / ART.SND activities, every LAN.ARTIC clip) follows
  review #2; an educator should still confirm it.
- **Educator question (review #3 MINOR-C, no code change):** 14 instruction slots of **unscored** ART.SND
  `guided_practice` activities stay A/B (e.g. `MED2-NOV-V-MS-1105-3-HELP@1`, `MED2-DEC-V-GS-1214-3-INTRO@1`,
  `MED2-JAN-V-PS-0108-3-INTRO@1`, `MED2-JAN-V-PS-0125-3-HELP@1`). Should instructions of unscored sound activities also
  be D (always full listening)? If yes, the classifier changes and the frames must be re-frozen before any
  definitive draw.
- Vowel length, prosody and naturalness are not certified by any automatic check.
- Review #7 checked revision 5; the revision-6 changes are self-reviewed and tested only.
- Exports are not signed (review #7 N-c): a stamp says who the page was set to, not who listened.
- Review #5 checked revision 4. The revision-5 changes (registry commit and pre-registration, ledger record matching,
  reviewer-bound acceptance, unstamped imports, newer-decision rule, relative paths) are self-reviewed and covered by
  unit and Playwright tests only; no fresh-context reviewer has checked them yet.
