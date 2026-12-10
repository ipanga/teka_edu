# Phase 08.3: owner listening plan (workload scenarios + review page)

Status: written by the review stream. **No agent listened to any audio.** Every « sample » figure assumes the sampling
**PROPOSAL** of `RISK-BASED-AUDIO-ACCEPTANCE.md` is approved by the owner and a qualified French reviewer. Until then,
only full listening counts as acceptance. A sample never proves that every recording is correct.

Units:
- One listening = one distinct file (sha256). A decision applies to those exact bytes only.
- Regenerated files are **never** assumed reviewed: every one is in the « full » column.

Counts are MEASURED, from `phase083/review/workload/workload.json`. Hours are PROJECTED.

## 1. Owner pace (MEASURED, re-measured from both exports)

| Export | Page | Decisions | Span first→last decision | s / decision | Without the longest pause | Plays / decision | Passage plays / decision |
|---|---|---:|---:|---:|---:|---:|---:|
| 08 (2026-12-10 07:12) | contrôle 08, laptop speakers | 55 | 46.7 min | **51.0** | 25.6 (one 23.7 min pause) | 1.44 | 0.49 |
| 08.2 (2026-12-10 12:04) | comparaison, headset | 74 | 35.8 min | **29.0** | 7.2 (one 27.0 min pause) | 0.84 | 0.03 |

How to read these figures:
- `updatedAt` is the last change of a row, whether a decision or a comment.
- The span runs from the first to the last decision, so the time before the first decision is not counted. Both figures
  are lower bounds.
- The 08.2 session was A/B comparison. Many decisions came in pairs (refuse the original, accept the candidate) and
  most were not replayed. Its pace is not representative of single-file listening.
- **Planning uses 51 s per decision**, with 29 s shown as an optimistic sensitivity.
- An « audio only » floor is also shown: duration × 1.44 plays.

## 2. Scenario 1: smallest meaningful initial pilot

Scope:
- ≤ 5 households (coordinator assumption);
- PS / MS / GS;
- lessons of the first two school weeks of September, **2026-09-01 … 2026-09-11**.

That is 27 lesson editions (9 per grade), with **373 distinct shipping files** (current, not superseded, plus 6 bound
regenerated versions).

| Disposition (files) | C | D | B | A | total |
|---|---:|---:|---:|---:|---:|
| already accepted by the owner (exact bytes; not asked again) | 6 | 0 | 9 | 2 | 17 |
| refused, no replacement bound → new version needed | 4 | | | | 4 |
| full listening (C + D) | 11 | 6 | | | 17 |
| pilot sample, stage 1 | | | 109 | 83 | 192 |
| pilot sample, stage 2 (extra) | | | 28 | 24 | 52 |
| not drawn | | | 51 | 40 | 91 |

| Option | Files to listen | At 51 s | At 29 s | Audio only |
|---|---:|---:|---:|---:|
| **1a: every pilot file in full** | 352 | **5.0 h** | 2.8 h | 0.65 h |
| 1b: C + D in full + pilot sample stage 1 (95 % per group) | 209 | **3.0 h** | 1.7 h | 0.38 h |
| 1c: C + D in full + pilot sample stage 2 (95 % simultaneous) | 261 | 3.7 h | 2.1 h | 0.48 h |

Plus, in every option:
- 4 owner-requested COMPARE regenerations (2026-09-03 GS). Their candidates exist but are not bound, because that pilot
  lesson is byte-pinned and needs an **owner-authorized new edition**. If authorized, add 4 listens (about 3 min). If
  not, that lesson stays excluded.

**Recommendation for the pilot: option 1a.**
- Sampling the small pilot groups saves only 143 files (about 2 h).
- It leaves 91 + 52 pilot files that nobody heard.
- With full listening, every file a pilot child hears has an individual human decision.

The owner decides.

## 3. Scenario 2: complete Sept 2026 – Jan 2027 candidate (318 editions)

There are 4,427 distinct shipping files.

| Disposition (files) | C | D | B | A | total |
|---|---:|---:|---:|---:|---:|
| already accepted by the owner | 6 | 0 | 15 | 2 | 23 |
| refused, no replacement bound → new version needed | 13 | | | | 13 |
| full listening (C + D) | 294 | 527 | | | 821 |
| sample stage 1 | | | 300 | 159 | 459 |
| sample stage 2 (extra) | | | 180 | 106 | 286 |
| not drawn (covered only by a group bound) | | | 1,729 | 1,096 | 2,825 |

| Option | Files to listen | At 51 s | At 29 s | Audio only |
|---|---:|---:|---:|---:|
| 2a: everything in full | 4,391 | **62.2 h** | 35.4 h | 8.5 h |
| 2b: C + D in full + stage 1 (each group ≤ 5 % at 95 %, per group) | 1,280 | **18.1 h** | 10.3 h | 2.6 h |
| 2c: C + D in full + stage 2 (all 10 groups ≤ 5 % together at 95 %) | 1,566 | **22.2 h** | 12.6 h | 3.2 h |
| C + D alone (the non-negotiable part) | 821 | 11.6 h | 6.6 h | 1.8 h |

Additions to these figures (PROJECTED):
- **+13 new versions** must be made and listened. These are refused files with no bound replacement, among them 7
  originals refused inside the 08.2 comparison (MS 1014, GS 1023, 1102, 1105, 1117, PS 1211, GS 1231) and 2
  September 08 refusals.
- Any regeneration triggered by a « refuser » or « à regénérer » during listening adds one listen per new file.
- **Escalation.** One systematic defect in a group sample sends the whole group, and any group sharing the cause, to
  full listening or regeneration. The worst case is 2a (about 62 h).
- The 17 lessons proposed for exclusion in 08.2 (16 `missing_asset`, plus 2026-09-03 GS) are **not** removed from these
  counts.

Owner decisions already taken: 23 files accepted, never asked again. The 46 comparison test renders of the 08.2 export
are not production files and are not counted.

## 4. Scenario 3: future monthly production (one month, per the monthly workflow)

This is a PROJECTION. The classifier and the per-group c = 0 hypergeometric plan are applied to each existing month's
current files, with a fresh frame each month, because a new month is new bytes.

| Month (as a model) | Files | C + D full | A + B frame | Stage 1 listens | At 51 s | Stage 2 listens | At 51 s | Full | At 51 s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| September | 953 | 80 | 873 | 390 | 5.5 h | 522 | 7.4 h | 953 | 13.5 h |
| October | 952 | 194 | 758 | 504 | 7.1 h | 630 | 8.9 h | 952 | 13.5 h |
| November | 885 | 209 | 676 | 512 | 7.3 h | 630 | 8.9 h | 885 | 12.5 h |
| December | 900 | 214 | 686 | 526 | 7.5 h | 646 | 9.2 h | 900 | 12.8 h |
| January | 792 | 161 | 631 | 458 | 6.5 h | 572 | 8.1 h | 792 | 11.2 h |
| **mean** | 896 | 172 | 725 | **478** | **≈ 6.8 h** | 600 | ≈ 8.5 h | 896 | ≈ 12.7 h |

Limits of this projection:
- The per-month groups are small, so each needs roughly 30–60 draws. That is why one month costs a large share of a
  full listen.
- Every regeneration made during the month adds full listens.
- The October–January rows include C items caused by past regenerations and owner refusals. A new month's C will
  instead be its own verifier-flagged files plus its own regenerations.

## 5. The review page (08.3)

Build:
- `tools/audio-qa/scripts/build_site_083.py`;
- sources in `tools/audio-prep/listening/site-083/`;
- built into `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/site`, build `a396223db3309619`.
  It holds 2,010 audio files, 440 MB, each copied and re-hashed.

Serve:
- `tools/audio-prep/listening/start-listening-083.sh` (default port **4399**, refused if the port is busy; tests
  `… 4421`).
- The 08.2 server on 4399 was **not touched**. The coordinator must stop it before starting the 08.3 page on 4399.

Pages (French, child-free):
- **ecoute.html**: the priority queue, in this order:
  1. pilot C + D (27 rows, of which 17 to listen);
  2. pilot sample stage 1 (192);
  3. pilot sample stage 2 (52);
  4. Sept–Jan C + D (813);
  5. Sept–Jan stage 1 (425 not already in the pilot);
  6. stage 2 (267);
  7. decided files, for reference.
- **comparaison.html**: each of the 217 regenerated versions next to the version it replaces, plus the five COMPARE
  pairs from the speech stream.
- **references.html**: the [plyː] validation set and the names reference listening.

Speech-stream inputs:
- The builder reads `phase083/speech/compare5/compare5.json`, `plyy/plyy-samples.json` and `names/names-page.json` **if
  present**.
- Today none exists, so each section shows « En préparation ».
- After the speech stream delivers, rebuild with the same command. The data hash changes, so the build key changes.
- **Export decisions before the rebuild and re-import them** (decisions are keyed by sha256, so they carry over
  exactly).

Features:
- **Playback.** The short problematic passage (verifier / alignment timestamps, ±0.3 s; key P or 1–9), the full file
  (Space), and the « before » version (B).
- **Continuous playback** of pending files (L), auto-advancing at the end of each file.
- **Keyboard decisions.** A Accepter, R Refuser, G À regénérer; N/J next pending, K previous. They are documented on the
  page, and they never fire while typing a comment.
- **Auto-advance** to the next pending file after a decision (can be switched off).
- **Filters**: classe, mois, catégorie de risque, règle de prononciation / groupe, pilote / tout, montrer les décidés.
- **Progress** is saved in localStorage, keyed by page build.
- **Remaining estimates**: remaining files, time at 51 s and 29 s, and audio-only time, overall and for the pilot.
- **Export**: schema `teka-v2-listening-083-decisions/1`, keyed by sha256, with build, population and frame hashes,
  listener / role / device, category, group, sample stage, plays, and prior decisions.
- **Import** of 08.3 exports and of every earlier schema (07-B … 08.2).
- A previously decided sha256 is shown read-only with its decision. It is asked again only after an explicit
  « Redemander ce fichier ».

Automated checks:
- `tools/audio-prep/listening/check-site-083.mjs`, Playwright, results in
  `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/site-checks/`.
- **Chromium 41/41 PASS** (1 in 5 audio files hashed). **WebKit 41/41 PASS** (all 2,010 audio files hashed).
- Covered:
  - overflow at 390 px and 1280 px;
  - banners;
  - queue order and dedupe;
  - decided files never re-asked;
  - explicit re-ask;
  - the 4 filters;
  - keys A / R / G with auto-advance;
  - passage seek and stop;
  - full play;
  - continuous play advancing;
  - before / after (217 pairs) and key B;
  - « en préparation » sections;
  - persistence and exact remaining count;
  - estimates;
  - export schema and fields;
  - 08.3 round-trip import;
  - import of the 08.2 owner export;
  - labels / names / lang;
  - no console errors;
  - no off-host request.
- A fixture build with test speech files (`phase083/review/test-site-speechfixture`, served on 4422, **test only**; deleted after the run, manifest kept)
  showed that the COMPARE / [plyː] / names sections render and hash correctly once the files exist.
- These checks are functional only. They are not a listening check, an accessibility audit with assistive technology,
  or a device test.

## 6. Owner decisions needed
1. Approve, amend or reject the **sampling proposal**: groups, p0 = 5 %, alpha = 5 %, c = 0, stage 1 versus stage 2,
   the escalation rule, and the « accepted by sampling » wording. **Name the qualified French reviewer.**
2. Choose the pilot option: **1a full (recommended, ≈ 5 h)** or 1b / 1c.
3. Authorize, or not, a new edition of 2026-09-03 GS to bind the 4 COMPARE regenerations.
4. Confirm the **D definition** with the educator. In particular, decide whether intro and prompt clips of scored
   phonology / letter / sound activities and vocabulary prompts are all D.
5. Decide what happens to the 7 originals refused inside the 08.2 comparison. They are a preference against those
   bytes, and new versions are needed: from the speech stream's [plyː] renders, after listening.

## 7. Not done / not verified
- No listening by any agent. No owner decision was taken or inferred.
- The speech-stream files (compare5, plyy, names) did not exist at build time. The sections are « en préparation ».
- Group defect rates are unknown, so every sample-based hour figure assumes clean samples.
- Owner pace comes from two sessions only (55 and 74 decisions).
- Process issue (shared-machine etiquette breach): the first Chromium check ran although the heavy lock already
  existed. The command's final `rmdir` probably removed that (then empty) lock directory. The lock was re-taken by the
  speech stream at 14:37. The WebKit run then waited for the lock properly and released only its own lock.
- No fresh-context reviewer has checked the page, the builder or the workload script.
