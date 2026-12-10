# Phase 08.3: owner listening plan (workload scenarios + review page)

Status: written by the review stream. **No agent listened to any audio.** Revision 2 (2026-12-10): independent review
#2 fixes, speech-stream adoption / references integrated. Revision 4 (2026-12-10): independent review #4 fixes,
classifier 1.3.0 (« plus » all-PASS files listened in full), freeze v3, per-decision listener stamp. Every « sample » figure
assumes the sampling **PROPOSAL** of `RISK-BASED-AUDIO-ACCEPTANCE.md` is approved by the owner and a qualified French
reviewer. Until then, only full listening counts as acceptance. A sample never proves that every recording is correct.
Sample **sizes** are fixed by the frozen plan; **which** files are drawn comes, for now, from a PREVIEW draw (public
phrase « apercu-non-definitif »). The definitive draw happens only after the owner approves the plan and types the
draw phrase; it will draw different files of the same sizes.

Units:
- One listening = one distinct file (sha256). A decision applies to those exact bytes only.
- **Correction (Phase 09-A, review #8):** a decision counts as listening (« heard », « already decided ») only with
  recorded playback of those bytes (`plays + passagePlays > 0`; 09-A pages: coverage ≥ 95 %). The 1,861 « accepter »
  rows of the 2026-12-10T22:16 export without playback are unplayed decisions: kept, never counted. Pilot figures with
  this rule: `docs/v2-phase09a/PILOT-MANIFEST.md`.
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

Scope: ≤ 5 households (coordinator assumption); PS / MS / GS; lessons of **2026-09-01 … 2026-09-11**: 27 lesson
editions (9 per grade), **373 distinct shipping files**.

| Disposition (files) | C | D | B | A | total |
|---|---:|---:|---:|---:|---:|
| already decided by the owner (exact bytes; not asked again) | 9 | 0 | 7 | 2 | 18 |
| refused / « à regénérer », no bindable replacement → new version needed | 4 | | | | 4 |
| full listening (C + D) | 10 | 6 | | | 16 |
| pilot sample, stage 1 | | | 109 | 83 | 192 |
| pilot sample, stage 2 (extra) | | | 28 | 24 | 52 |
| not drawn | | | 51 | 40 | 91 |

| Option | Files to listen | At 51 s | At 29 s | Audio only |
|---|---:|---:|---:|---:|
| **1a: every pilot file in full** | 351 | **5.0 h** | 2.8 h | 0.65 h |
| 1b: C + D in full + pilot sample stage 1 (95 % per group) | 208 | **2.9 h** | 1.7 h | 0.39 h |
| 1c: C + D in full + pilot sample stage 2 (95 % simultaneous) | 260 | 3.7 h | 2.1 h | 0.48 h |

Plus, in every option, the 4 blocked files are the 2026-09-03 GS COMPARE clips the owner asked to regenerate. That
pilot lesson is byte-pinned: binding any new version (including the adopted `COMPARE-1-POS@3`) needs an
**owner-authorized new edition**. If authorized, add their listens; if not, that lesson stays excluded.

Stage-1 familywise risk in the pilot (NOTE 1): nominal 1 − 0.95⁸ = 33.7 %; with the exact plans (3 groups are
censuses) at most **19.7 %** that at least one pilot group is wrongly accepted. Stage 2 brings it under 5 %.

**Recommendation for the pilot: option 1a.** Sampling the small pilot groups saves 143 files (about 2 h) and leaves
91 + 52 pilot files that nobody heard. With full listening, every file a pilot child hears has an individual human
decision. The owner decides.

## 3. Scenario 2: complete Sept 2026 – Jan 2027 candidate (318 editions)

There are 4,428 distinct shipping files.

| Disposition (files) | C | D | B | A | total |
|---|---:|---:|---:|---:|---:|
| already decided by the owner (incl. 37 adopted owner-accepted renders) | 49 | 0 | 8 | 2 | 59 |
| refused / « à regénérer », no bindable replacement → new version needed | 7 | | | | 7 |
| full listening (C + D) | 329 | 684 | | | 1,013 |
| sample stage 1 | | | 261 | 156 | 417 |
| sample stage 2 (extra) | | | 158 | 98 | 256 |
| not drawn (covered only by a group bound) | | | 1,673 | 1,003 | 2,676 |

| Option | Files to listen | At 51 s | At 29 s | Audio only |
|---|---:|---:|---:|---:|
| 2a: everything in full | 4,362 | **61.8 h** | 35.1 h | 8.4 h |
| 2b: C + D in full + stage 1 (each group: with 95 % confidence at most ≈ 5 % defective, per group) | 1,430 | **20.3 h** | 11.5 h | 2.9 h |
| 2c: C + D in full + stage 2 (all 9 groups together at 95 %) | 1,686 | **23.9 h** | 13.6 h | 3.4 h |
| C + D alone (the non-negotiable part) | 1,013 | 14.4 h | 8.2 h | 2.1 h |

Change against revision 1 (v1: C + D 821, 2b 1,280 / 18.1 h, 2c 1,566 / 22.2 h): D grew with review #2 MAJOR-1
(every role of scored sound activities, every articulation clip); 36 more files are already decided thanks to the
adoption of owner-accepted renders; 6 fewer files are blocked. Change against revision 3 (C + D 942, 2b 1,396 /
19.8 h, 2c 1,678 / 23.8 h): the 71 « plus » all-PASS files are now listened in full (review #4 MINOR-1): +71 full,
−37 stage 1, −14 stage 2.

Stage-1 familywise risk (NOTE 1): nominal 1 − 0.95⁹ = 37.0 %; with the exact plans at most **33.0 %** (B-SENS is a
census) that at least one group is wrongly accepted. Option 2c (stage 2) brings it to ≤ 5 %.

Additions to these figures (PROJECTED):
- **+7 new versions** to make and listen (4 pilot COMPARE clips above; `MED2-P04-VOICE-PS-0915-A1-INTRO`,
  `MED2-P04-VOICE-MS-0921-1-POS`, `MED2-NOV-V-GS-1102-2-RETRY`, refused with no bindable replacement).
- Any « refuser », « à regénérer » or « incertain » during listening adds work: a new version, or a second qualified
  listener for « incertain ».
- **Escalation.** One defect in a group sample sends the whole group, and every group carrying the same cause, to full
  listening or regeneration. Groups overlap (B-NUM carries 240 liaison mismatches and 96 name forms; B-LIA-OBL 164
  mismatches and 86 names), so one liaison defect can escalate several groups. Worst case: 2a (≈ 62 h).
- The 17 lessons proposed for exclusion in 08.2 are **not** removed from these counts.

## 4. Scenario 3: future monthly production (one month, per the monthly workflow)

PROJECTION: classifier 1.3.0 and the per-group c = 0 plan applied to each existing month's current files, with a
fresh frame each month (a new month is new bytes).

| Month (as a model) | Files | C + D full | A + B frame | Stage 1 listens | At 51 s | Stage 2 listens | At 51 s | Full | At 51 s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| September | 953 | 90 | 863 | 390 | 5.5 h | 514 | 7.3 h | 953 | 13.5 h |
| October | 952 | 270 | 682 | 553 | 7.8 h | 663 | 9.4 h | 952 | 13.5 h |
| November | 885 | 262 | 623 | 540 | 7.7 h | 649 | 9.2 h | 885 | 12.5 h |
| December | 900 | 250 | 650 | 542 | 7.7 h | 650 | 9.2 h | 900 | 12.8 h |
| January | 792 | 230 | 562 | 498 | 7.1 h | 592 | 8.4 h | 792 | 11.2 h |
| **mean** | 896 | 220 | 676 | **505** | **≈ 7.2 h** | 614 | ≈ 8.7 h | 896 | ≈ 12.7 h |

Limits: per-month groups are small (30–60 draws each), so one month costs a large share of a full listen; every
regeneration adds full listens; the October–January C items include past regenerations and refusals.

## 5. The review page (08.3)

Build: `tools/audio-qa/scripts/build_site_083.py` (sources `tools/audio-prep/listening/site-083/`) into
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/site`, **build `818806061acbcc83`**: 2,191
audio files (476 MB), each copied and re-hashed; manifest `phase083/review/site.manifest.json`.

Serve: `tools/audio-prep/listening/start-listening-083.sh` (default port **4399**, refused if busy; tests `… 4421`).
The coordinator must stop the 08.2 server on 4399 before starting the 08.3 page there. A test server of this build runs
on 4421.

**The build key changed** (new population, frames and speech sections): export your decisions from any earlier 08.3
build before switching, then import them; decisions are keyed by sha256, so they carry over exactly.

Pages (French):
- **ecoute.html**, the priority queue (1,935 rows): 1. pilot C + D (28); 2. pilot sample stage 1 (192); 3. pilot
  stage 2 (52); 4. Sept–Jan C + D (964); 5. Sept–Jan stage 1 not already in the pilot (421); 6. stage 2 (262); 7.
  decided files for reference (16). Sample rows carry the tag « tirage d’APERÇU (non définitif) » and every page shows
  a PREVIEW banner until a definitive draw exists.
- **comparaison.html**: each of the 224 regenerated or adopted versions next to the version it replaces; and the
  **COMPARE section** from the speech stream (`compare5.json`): 6 new [plys] candidates of the 5 COMPARE media, each
  next to the original the owner accepted ([ply]); worded as « choix éditorial TEKA [plys] (les deux formes sont
  admises) », with the requested form and the automatic verdict
  (2 are AUTO_FAIL, shown anyway; nothing is hidden). COMPARE-1-PROMPT and COMPARE-3-PROMPT share text and bytes;
  one decision covers both only if the owner says so.
- **references.html**:
  - **« plus » [plyː] validation set** (`plyy-samples.json`, 12 before/after pairs, negation contexts): the [plyː]
    form has **never been heard by the owner**. The 3 owner-accepted « __plySEC » renders requested **[plˌy]
    (secondary stress), not [plyː]**; the page states this and lists the owner's earlier « plus » decisions with their
    real requested forms.
  - **Recurring names** (`names-page.json`): one reference file per name (Oka, Sara, Nino, Malia, Moïse, Lisa), TEST
    files, each decided on its exact sha256 (accepter = this pronunciation becomes the reference).
- **Adopted owner-accepted renders** (37) are in the population as decided: shown read-only with « Déjà décidé », never
  re-asked unless « Redemander ce fichier » is pressed.

Features: passage playback (key P or 1–9, ±0.3 s), full play (Space), « before » version (B), continuous playback (L),
keyboard decisions **A Accepter, R Refuser, G À regénérer, I Incertain** (new; counted as a defect in a sample until a
second qualified listener resolves it), N/J next pending, K previous; auto-advance; filters (classe, mois, catégorie,
règle / groupe, pilote / tout, décidés); progress in localStorage by build; remaining estimates at 51 s and 29 s plus
audio-only time; export `teka-v2-listening-083-decisions/1` keyed by sha256 with build, population and frame hashes,
`sampleDraw` / `samplePreview`, listener / role / device, category, group, sample stage, plays, prior decisions;
import of 08.3 exports and every earlier schema (07-B … 08.2). **Attribution (review #3 MAJOR-B):** an 08.3 export
from another listener (different name or role) is never re-attributed: its decisions are kept with their original
listener / role and exported apart in `files[].importedDecisions`; the export's own `decision` is only the current
listener's. Restoring one's own export (same name and role) restores one's own decisions; on a fresh page the import
asks « c'est moi / quelqu'un d'autre ». Review #4 MINOR-3: every decision is stamped with the listener and role when it
is made (`decidedBy` in the export); no decision is possible before a name and role are given; once the page holds its
own decisions, the name and role cannot be changed there (another person uses an empty page). Review #5: an own export
without per-decision stamps is restored unstamped (`stampedAtDecision: false`, never counted as qualified); re-importing
an older own export never overwrites a newer decision on the page and the page says how many it kept. Name decisions are in the same export, keyed by the
name file's sha256 (the speech stream's own schema is `teka-v2-listening-083-names-decisions/1`; mapping is by sha256).

Evaluating a listening session against a sample: `tools/audio-qa/scripts/acceptance_evaluate.py` (see
`RISK-BASED-AUDIO-ACCEPTANCE.md` §3f): it redraws the sample and refuses a mismatching manifest, keeps every listener's
decisions, treats any non-accept (including « preferred ») as a defect unless the qualified reviewer named with
`--qualified-reviewer` adjudicates it (conflicting adjudications are a defect), and blocks a group on any
defect heard on any file of its frame. On the preview draw it reports at best « WOULD PASS (preview) ».
« Incertain » is resolved only by an adjudication record from a qualified reviewer (by default role « francophone »).

Automated checks: `tools/audio-prep/listening/check-site-083.mjs` (Playwright), results in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review/site-checks-v2/`, on build `818806061acbcc83` (2026-12-10, under the shared heavy lock):
- **WebKit 27.2: 56/56 PASS** (revision 6 rerun, 2026-12-10), every audio file of the page hashed (2,178) plus the 42 speech-stream files;
- **Chromium: 56/56 PASS**, 1 in 5 files hashed (436) plus the 42 speech-stream files.
- New in revision 5 (review #5 N2, N3): unstamped own import stays unstamped; an older own export never overwrites a
  newer decision and the page says so. The build id is computed from the data, so it did not change with the script.
- New in revision 4 (review #4 MINOR-3): no decision before a name and role; each decision stamped with listener +
  role; identity change refused once own decisions exist; export carries `decidedBy`; both import orders (« c'est
  moi » on a fresh page restores own decisions; « quelqu'un d'autre » before naming keeps them apart and does not
  re-attribute them when a name is typed).
- Covered: overflow at 390 / 1280 px; banners; PREVIEW banner and sample tags; queue order and dedupe; decided files
  never re-asked; explicit re-ask (4 decision controls); 4 filters; keys A / R / G / **I** with auto-advance; passage
  seek and stop; full play; continuous play; before / after (224 pairs) and key B; COMPARE section with originals;
  [plyː] and names sections rendered and decidable; the [plˌy] vs [plyː] labelling; adopted bytes counted as decided;
  COMPARE worded as a TEKA editorial choice; a foreign 08.3 import keeps its listener / role and is exported apart
  (`importedDecisions`); persistence and exact remaining count; estimates; export schema and fields; 08.3 round-trip import; import of the 08.2
  owner export; labels / names / lang; no console errors; no off-host request.
- These checks are functional only: not a listening check, not an assistive-technology audit, not a device test.

## 6. Owner decisions needed
1. Approve, amend or reject the **sampling proposal** (groups, p0 = 5 %, alpha = 5 %, c = 0, stage 1 vs stage 2,
   escalation, « accepted by sampling » wording, who may adjudicate); **name the qualified French reviewer**; at
   approval, **announce and record the draw phrase** (before anyone listens to A/B files), which then fixes the
   definitive sample; one definitive draw per freeze.
2. Choose the pilot option: **1a full (recommended, ≈ 5 h)** or 1b / 1c.
3. Authorize, or not, a new edition of 2026-09-03 GS (4 COMPARE clips to regenerate; adopted `COMPARE-1-POS@3`).
4. Confirm the **D definition** with the educator (every role of scored sound activities, every articulation clip),
   and answer: should the 14 instruction slots of **unscored** ART.SND guided-practice activities also be D?
5. COMPARE: for each of the 5 media, keep the accepted [ply] original or a new [plys] candidate.
6. [plyː]: listen to the 12-pair validation set before any [plyː] form is used for production regeneration.
7. Names: accept or refuse each reference pronunciation (6 files).
8. **Ledger rule across causes** (review #5 N4, `RISK-BASED-AUDIO-ACCEPTANCE.md` §4b): « plus » goes to full listening
   because of its pre-freeze refusals, while B.number, B.liaison_obligatory and A.recogniser_doubt (similar refusal
   ratios) stay sampled. Approve in writing with the qualified reviewer, or send them to full listening too
   (Sept–Jan stage-1 option 20.3 h → 44.7 h by group; pilot 2.9 h → 4.2 h), which needs a new freeze.
9. At plan approval, optionally pre-register the sha256 of the draw phrase (`acceptance_sample.py preregister`);
   the definitive draw commits its own registry entry before revealing the sample. **Write down the « ANCRE DE TIRAGE »
   it prints (draw commit + manifest sha256 + phrase sha256) outside the repository, before anyone listens**: the
   definitive evaluation requires it (review #7 M1).

## 7. Not done / not verified
- No listening by any agent. No owner decision was taken or inferred.
- No definitive sample: only a preview draw exists.
- Group defect rates are unknown; every sample-based hour figure assumes clean samples.
- Owner pace comes from two sessions only (55 and 74 decisions).
- Process issue, revision 1 (recorded, not repeated): the first Chromium check of revision 1 ran although the heavy
  lock existed, and its final `rmdir` probably removed that (then empty) lock directory. Since then every heavy run of
  this stream waits with `mkdir`, writes an owner file, and removes the lock only if the owner file is its own.
- Review #5 checked revision 4. No fresh-context reviewer has checked the revision-5 changes (registry commit and
  pre-registration, ledger record matching, reviewer-bound acceptance, page import rules, relative paths).
