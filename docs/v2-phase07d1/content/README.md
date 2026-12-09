# Phase 07-D.1 content stream (owner order §5)

Written 2026-12-09 by Claude Code, branch `claude/v2-p07d1-content` (from `v2-phase07d-candidate` 9751441). Local
only: nothing pushed, published or adopted. The owner-preview database `teka_test_p07a_owner` (127.0.0.1:45530) was
only read (READ ONLY transactions). Current sources under `content/` are unchanged; no playable edition changed. Self-
review only: no educator review, no listening, no rights review; no human gate is closed.

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/content/`.
Page (French, static, no script, CSP `default-src 'none'`): `…/phase07d1/content/site/index.html`.

## 1. The 16 documented-defect corrections as local candidate editions

**Status of every item: « candidate non approuvée », « nouvelle écoute requise ».**

- Candidates: `candidates/` (drop-in copies of the 10 changed lesson sources, next version number) and
  `candidates/index.json` (every changed field, old/new text and refs). Made by `tools/make-candidates.py` from the
  current sources + the 05-B overlay (`content/v2/phase05b/editions.json`). 16 text fields in 10 lessons:
  A1 PS-9001 (1), A2 MS-9001 (2), A3 MS-9005 (1), A7 PS-9012 (2), A6 GS-9012 (1), A4 MS-9013 (1), C-MS10 MS-9014 (1),
  B3 GS-9014 (2), A5 MS-9016 (2), B2 GS-9018 (3).
- One addition beyond 05-B (A6): the « aliments » group picture of `gs-b2-0908-1` was the mango, scored in
  `gs-b2-0908-2`; it becomes the bread picture of the corrected example (no new picture).
- New narration ids use **@3**: @1 is the playable clip, @2 is the 05-B render (published only in a 05-B isolated
  fixture DB), so no historical id@version is rebound. Pictures are reused with their recorded id@version and bytes.
- Demonstration check (`tools/check-demos.py`, `…/demo-check/demo-check.json`): text + picture-id leaks of a
  demonstration into a scored answer of the same or a later activity, plus specific checks (B2 order of mention, B3,
  C-MS10). Current editions: 32 leaks, 6 specific checks failed; candidates: 0 and 0. Notes kept (not defects): demo
  picture shown as a distractor (MS-9013, PS-9001, MS-9014), and the apple group picture of `gs-b2-0908-2`, scored
  first in `gs-b2-0908-1` (05 audit convention). Agent observations per lesson are on the page (e.g. MS-9005: the
  scored « dîner » picture also shows a lamp and a night window).
- Audio: 16 files rendered ONLY for the candidates by the 07-D pipeline (`tools/audio-prep/teka_audio/candidates_d1.py`,
  container, offline), voice profile `siwis-07b-poc` (voix B, provisional, not approved), lexicon
  `teka-lexicon/2026.12.09-d1`, rules `teka-rules/2026.12.09-d1`, git f207776 (clean). Store, provenance (one per file,
  `check_provenance` clean), manifest: `…/audio-render/run-2/` (`render-manifest.json`, `SHA256SUMS`). -20.0 LUFS,
  0 clipped samples. **Nobody listened.** (run-1 failed before rendering: module path with `python -I`.)
- Illustrations: none missing, so no illustration request and no WAITING_FOR_ILLUSTRATIONS. Used: September library
  (chair, pineapple, socks, girl-reads-on-mat) and 5 existing 05-B pictures (`MED2-P05B-ART-MS-ADULT-LIGHTS-LAMP@1`,
  `-PS-CLOTH-RED@1`, `-GS-BREAD@1`, `-MS-LADLE@1`, `MED2-PILOT-ART-DEMO-MS-GROUPING@3`), AI-generated, looked at by the
  agent only: art acceptance, educator review and rights (G4) pending.
- Builder dry run (`tools/dryrun-builder.sh`, `…/builder-dryrun/run-2/`, 16/16 steps as expected): disposable store,
  first release + edition-2 correction (the owner-preview state), then the candidates through local commit objects
  `refs/p07d1/dryrun-candidates*` (never on the branch, never pushed) and an append-only candidate media root
  (`tools/append-media-root.py`, `…/media-root-candidates/`, manifest `da899e37…`). Result: the **8 September
  lessons are accepted as new editions** (v2 superseding v1, `built_unapproved`, 13 new clips pinned = renders),
  a rebuild is `nothing_to_publish`; without the candidate media `pinning_failed`. **The 2 baseline edition-3
  candidates (A1, A2) are refused** (`baseline_invalid`; with the flag `baseline_edition_ledger`): the builder has no
  edition-3 path. Adding one is a reviewed builder change (not done). run-1: baseline steps used a stale ledger
  (script bug), see `run-1.NOTE`.
- **Update 2026-12-09, builder edition-n path (commit 5cdc132, dry-run fix d8dffce).** The builder now builds edition
  n >= 3 of a 2026-09-03 baseline only by explicit declaration: `--baseline-edition <n> --baseline-key <key>…`, source
  `content/v2/pilot/<file>-edition-<n>.json`, each named key at ledger edition exactly n-1, every baseline with an
  edition-n file named; the package is exactly those keys at latest+1 (resume closed); the declaration is recorded in
  `release-manifest.json` `inputs.baselineCorrections` and later ordinary builds derive the edition from it
  (`docs/v2-phase07b/ops/PACKAGE-BUILDER.md` 0f). Tests `tests/unit/v2-p07d1-baseline-edition-n.test.ts` (9; all 9 fail
  on the previous builder, `…/checks/edition-n-fail-before/`; the old CLI refused `--baseline-edition 3` as usage).
  Checks `…/checks/edition-n-r2/`: tsc 0, eslint 0, builder unit 74/74, full unit 1815/1815. Dry run
  `…/builder-dryrun/run-4/` **29/29 steps as expected**: the 8 September candidates as v2 (same package digest
  `f53ffa32…` as run-2) and **A1/A2 as edition 3** (`pilot.ps.les-mots-du-jardin@3`, `pilot.ms.le-panier-d-oka@3`
  superseding 2, `built_unapproved`, 3 new clips pinned = renders): all 10 candidate lessons (16 corrections, 16/16 new
  clips) built, none published. Refused as designed: no flag (`nothing_to_publish`), flag 2, n = 4, MS not declared,
  no key, stale ledger, no edition-3 source, a second edition 3; after edition 3 an ordinary build is
  `nothing_to_publish`, without the edition-3 file `baseline_invalid`, with the older ledger `ledger_stale`. The
  edition-3 files exist only in the local dry-run commit object; `content/` on the branch is unchanged. run-3 is
  invalid (script bug: new paths not added to the commit), see `run-3.NOTE`. Page regenerated (`…/site/`; previous
  page kept as `…/site-r1-before-edition3/`).
  Fresh-context reviewer session (read the diff 8ec680f..d8dffce and the builder code, ran the 3 baseline test files;
  did not run real builds, install/ledger/verify or the validator against an edition-n file): no path to an
  undeclared edition or older content found; 1 major (fail-closed) + 3 minor findings, all addressed in the review-fix
  commit: a later edition-3 correction of another baseline was blocked (fixed); declarations were accepted from any
  `--release-manifest` path and checked loosely (now only from `--prior-store` release files, consistency-checked);
  edition-n content is not hash-pinned in code (documented limit: owner review of the file is the gate); a symlinked
  edition-n file escaped the undeclared check (now refused). The 3 new tests for these fail on d8dffce
  (`…/checks/edition-n-review-fail-before/`). The CLI-only rule (declarations stripped from `--release-manifest`) has
  no unit test. The fixes were not re-reviewed by a fresh session.
  Final verification at 26fe3f9 (clean tree; receipt `…/final-driver.exit`): `…/checks/edition-n-r3/` tsc 0, eslint 0,
  builder unit 74/74, full unit 1815/1815; dry run `…/builder-dryrun/run-5/` 29/29 (package digests identical to
  run-4: candidates `f53ffa32…`, edition 3 `64bff40a…`); rehearsal 07-B `…/rehearsals/rehearsal-07b-20261209T110410Z/`
  84/84 PASS; release replay 07-B.1 `…/rehearsals/release-replay-20261209T110410Z/` 84/84 PASS (disposable clone
  `teka_test_p07b1_ops_inv` re-made from a read-only dump of the owner preview, dropped by the replay). The
  20261209T105831Z rehearsal runs are invalid (tree edited during the run: `builder_dirty`), see its `.NOTE`.

## 2. The 30 other wording proposals (proposal; the owner decides)

`triage-30.json`, on the page. All 30 are `guided_practice` (never judged; the player already shows « J’ai fini »).
(a) essential pedagogical improvement: 3 (gs-b4-0922-1, gs-b4-0922-2: point to the referent of the relative clause
among two children; d0924-tasse: « Ne grimpe pas » into the prompt) → propose a candidate edition without the
redundant « touche « J’ai fini » ». (b) unnecessary adult involvement or physical material: 11 → do not adopt.
(c) other/neutral: 16 → keep current wording. C-MS04 (MS 04 intro pictures vs Nino/Sara) stays open separately.

## 3. 2026-09-03 edition 2: accepted as TECHNICAL baseline

Owner decision (order §5.3), recorded 2026-12-09: the edition-2 sources
(`content/v2/pilot/*-edition-2.json`) are the **technical baseline** of the three 2026-09-03 lessons. Technical only:
**not** a pedagogical approval, **not** a media approval, **not** a rights (G4) approval; the DB event reason still
reads « Validation technique de la fixture fictive locale. Avis pédagogique et média en attente. »

Re-verification (`tools/query-baseline.sh`, `tools/verify-baseline.mts`, `…/baseline-db-verify/run-1/`):
- identity: database `teka_test_p07a_owner`, port 45530, system identifier 7715376950770929923, OID 6118505,
  session `transaction_read_only = on`;
- the export is byte-identical to the 07-D export (editions, events, visible editions, September sha list; 69
  September editions); visible editions are @2 for PS, MS, GS;
- 6 editions × 5–6 checks, 0 failures (DB hash recomputed, 07-C dump export, committed published JSON, builder pin,
  re-pinned source, edition-2 source sha256);
- recorded provenance (`phase07c/content/baseline-v2-provenance/`): `SHA256SUMS-final` 17/17 OK. The older
  `SHA256SUMS` fails on `db-edition-events-2026-09-03.json`: its recorded hash is the empty-file hash (written 4 s
  before the file), superseded by `SHA256SUMS-final`.

Docs that called this a pending decision now carry a dated note: `docs/v2-phase07c/content/README.md` (owner
decisions §1), `docs/v2-phase07d/GUIDE-PROPRIETAIRE-07D.md` (item 10), `docs/v2-phase07d/content/RAPPROCHEMENT-SEPTEMBRE.md`.

## 4. ps1202-3

Comparison kept. Instruction (turtles → « Maintenant, Oka cueille des bananes… »), prompt, help, positive, retry and
both group pictures are about bananas; the answer (3 compact vs 1 spread, target « le plus ») matches the prompt and
« même serrées »; the cups are only the announced demonstration object and picture; every clip transcript equals its
text. To judge: three themes in one intro, the same 3-vs-1 quantities in the demo, and on phones (≤ 560 px, CSS
reading only) the correct group is stacked on top, where the demo concludes « en haut, il y en a plus ». Owner preview
still holds edition 1 only (read-only, `…/ps1202-3/`). INTRO@2 not listened to.

## 5. The 54 unused September files

Kept: 54/54 re-hashed, 46 + 8, 0 problems; the 46 still tracked in Git (`tools/check-54.py`, `…/sept-audio-54/`).

## Not verified

No listening; no educator review; pictures judged only by id/alt text and an agent look; no player/browser run of
the candidate lessons; no publication or DB load of the candidate packages (edition 3 included).
