# Phase 09-A: audio corrections (DRAFT)

Status: audio stream, Claude Code, self-review only (not independent). **No agent listened to audio.** Nothing is
published; no production action. Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/`.

## 1. Independent review #8 fixes (decisions count only with recorded playback)

Commits 54751f0, 699c20e on `claude/v2-p09a-audio`.

- BLOCKER-1: `sample_eval.playback()` (09-A rows: coverage >= 0.95 or listenedToEnd; legacy rows: plays +
  passagePlays > 0; no evidence field: not played). Applied in `file_status`, `acceptance_evaluate.py`
  (adjudication, ledger import, `unplayedAcceptances` reported), `namerefs.apply_owner_decisions` (an unplayed accept
  leaves the name pending). Test on the real 2026-12-10T22-16-37 export: 1,883 accepts, 1,861 unplayed, 22 counted.
- MAJOR-2: same gate in `build_audio_status.py` and `reconcile_candidate.py`. New reconciliation run r6
  (`phase09a/audio/reconciliation/r6/`, exit 0; r5 runs kept). Lesson dispositions unchanged (223 / 78 / 17,
  candidate set 230, replaceReady 7). audioCounts moved from resolved_by_replacement to defect_unresolved for
  2026-09-21 MS, 2026-11-24 PS, 2026-11-26 MS (unplayed accepts of MS-0921-1-POS@3, NOV-PS-1124-3-POS@3,
  NOV-MS-1126-3-POS@3; also P04-MS-0921-2-POS@3). None is in the pilot window or in the candidate set.
- MINOR-3: `--draw-anchor` recorded in the result (`drawAnchor: {given, check}`).
- MINOR-4: the 09-A page records real coverage / ended evidence and keeps it through export and import.
- NOTE-6 (positive rebuild-manifest test): not done; it needs a definitive draw-registry fixture.
- Docs: `docs/v2-phase08.3/RISK-BASED-AUDIO-ACCEPTANCE.md` §3f / item 5 / §4a, `OWNER-LISTENING-PLAN.md` units.

## 2. Re-registration (commit fb13be9)

Tool `tools/audio-prep/teka_audio/reregister_09a.py` (tests `tools/audio-prep/tests/test_p09a.py`). Bytes the
owner accepted **with playback** (08 export, plays = 1) whose version ids were TD-52-blocked get fresh versions;
bytes are copied (verified, read-only), never overwritten. Output `phase09a/audio/reregister/`.

| New ref | sha256 | Bound in |
|---|---|---|
| PS-0915-A1-INTRO@3 | `8dc57e0f…` | `candidates/content/v2/september/2026-09-15/PS.json` (`259878d9…`) |
| MS-0921-1-POS@4 | `026fb4aa…` | `candidates/content/v2/september/2026-09-21/MS.json` (`4cb634ec…`) |
| MS-0921-1-POS@5 | `e62a49d3…` | not bound (alternative render, owner choice) |

## 3. The 7 refused files, recomputed with played decisions only

| Media | 09-A status |
|---|---|
| PS-0915-A1-INTRO | resolved: re-registered @3, bound |
| MS-0921-1-POS | resolved: re-registered @4, bound; @5 available |
| GS-1102-2-RETRY | @2 `b3051482` accepted with playback; bindable in a new November edition (outside the pilot) |
| COMPARE-1-POS | @3 accepted with playback, in edition 3 |
| COMPARE-2-RETRY | @2 accepted with playback, in edition 3 |
| COMPARE-3-INTRO | @2 `01c46a75` in edition 3, never heard: `unheard_candidate` on comparaison.html |
| COMPARE-3-POS | @2 `91d4a85a` in edition 3, never heard: `unheard_candidate` on comparaison.html |

No new Piper render was made: the two unresolved files already have 08.2 Piper/siwis candidates rendered with the
context-aware « plus » rule ([plys] in these affirmative contexts), automated « plus » check PASS, FOCUSED_REVIEW,
never presented to the owner. Rendering a third version before the owner hears these would add work without evidence
that the existing ones fail.

## 4. GS 2026-09-03 edition 3: remaining decisions

1. Listen to COMPARE-3-INTRO@2 (`01c46a75…`): accept / refuse.
2. Listen to COMPARE-3-POS@2 (`91d4a85a…`): accept / refuse.
3. Choose COMPARE-1-INTRO: keep @1 (`1a03be91`, in edition 3) or take @2 (`57ac6a50`) / @3 (`b70659c9`). All three were
   accepted with playback; @2 and @3 are automated AUTO_FAIL phones_many. Choosing @2 / @3 requires a rebuilt edition.
4. Listen to the one other edition-3 file with an unplayed decision (slot 2026-09-03-GS: 15 files, 12 heard_accepted,
   1 unplayed_decision, 2 pending_listening = items 1 and 2). All three are on pilote.html.
5. Educator review and owner acceptance of the edition (human gates).

## 5. Workload with genuine decisions only (MEASURED counts, PROJECTED hours)

Script `tools/audio-qa/scripts/workload_09a.py` → `phase09a/audio/workload-09a.json`. Shipping set = the 08.3
population minus superseded refs (edition 3 and the re-registrations are not yet in it). Distinct files, each counted
once (first month it appears). Sampling remains a proposal and is not applied.

| Month | Files | heard | unplayed | pending | blocked | Remaining | h @51 s | h @29 s | audio h |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| September | 953 | 36 | 402 | 509 | 6 | 911 | 12.9 | 7.3 | 1.11 |
| October | 951 | 8 | 378 | 565 | 0 | 943 | 13.4 | 7.6 | 1.22 |
| November | 878 | 11 | 392 | 474 | 1 | 866 | 12.3 | 7.0 | 1.20 |
| December | 876 | 9 | 374 | 493 | 0 | 867 | 12.3 | 7.0 | 1.22 |
| January | 770 | 4 | 315 | 451 | 0 | 766 | 10.9 | 6.2 | 1.06 |
| **Sept-Jan (distinct)** | 4428 | 68 | 1861 | 2492 | 7 | 4353 | 61.7 | 35.1 | 5.81 |

Categories C + D (higher risk) remaining: 1,004 files, 14.2 h at 51 s. Pilot: 351 files, 4.97 h at 51 s (see
`PILOT-MANIFEST.md`).

## 6. Independent review #9 fixes

Findings: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/review-independent-9/FINDINGS.md`.

- MAJOR-1 (import trusted imported coverage): imported rows are tagged `imported` + `importSource` (file name, sha256 of
  the file bytes); imported listening records are display-only; a new decision always needs in-page playback;
  inconsistent rows are rejected in the page and again by the shared definition in every consumer (see below).
- MAJOR-2 (listening not bound to the decision): each decision records `firstPlayAt`, `lastFullPlayEndedAt`,
  `lastFullPlayCoverage`; the page requires a full play pass that ended while the card was current; quick successive
  decisions are flagged `burstFlag`, exported, and never counted (`burst_flag` disposition in the pilot manifest).
- MINOR-3: playback while muted or at volume 0 earns no coverage.
- MINOR-4: rows attributed by `decidedBy.role`; role conflicts kept and exported.
- MINOR-5: one shared definition `tools/audio-prep/teka_audio/playback.py` (in the audio-prep tree because only that tree
  is mounted in the container); all consumers delegate to it; the pilot manifest computes owner and reviewer
  dispositions separately (`disposition`, `reviewerDisposition`).
- MINOR-6: owner URL `http://127.0.0.1:4399/pilote.html`; storage scope and export/import documented.
- MINOR-7: the « plus » section text follows the real status: all 12 after-files are accepted with playback, so it is
  information only.
- NOTE-8: in-page full play required for the COMPARE-1-INTRO choice. NOTE-10: `lessonsReady` is 0 by construction while
  the global human gates are open; stated in `totals.lessonsReadyRule`, plus `lessonsAudioReadyNoContentDefect`.
  NOTE-11: a name change keeps the current card.
- Effect on counts: none. Rebuilt pilot manifest sha256 `e067124b…` (was `eb6f9242…` only because of new fields):
  27 / 373 / 22 heard / 256 unplayed / 95 pending / 0 blocked / 351 remaining, 0 dispositions changed.
- Test fixture times in `test_risk_acceptance.py` moved from 2026-12-11 to 2026-12-01: the new future-timestamp rule
  correctly rejected them (UTC clock still 2026-12-10).

## 7. Independent review #12 fixes

Findings: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/review-independent-12/FINDINGS.md`.

- NEW-1 (two tabs lost decisions): one active tab per browser profile (`teka-ecoute-09a/v1/active` + `storage` event).
  Opening the page in another tab makes the earlier tab read-only (French notice; no save, playback, decision or
  import) until « Continuer dans cet onglet », which re-reads the stored state. The burst timer
  (`lastDecisionAtMs`) is stored, so it is shared between tabs.
- NEW-2 (`playback.py` chose the rule from the row's fields): the rule is now chosen by the export schema, passed by
  every consumer (`SCHEMA_09A`, the 08 / 08.2 / 08.3 schemas, `ledger`). A row under the 09-A schema must carry the
  09-A fields; 09-A-only fields inside a legacy export fail closed; `burstFlag: true` always fails closed; a missing
  decision time is inconsistent (09-A and the three export schemas; every real export row has one). Unit tests use the
  pb-forgery12 cases. Release-candidate and risk-acceptance fixtures gained a decision time.
- NEW-3 (imports replaced local records silently): a newer imported record keeps the replaced one in `history` and in
  `conflicts` (exported); an import onto bytes the same role already accepted with playback (build-time) is a conflict,
  never applied. In the pilot manifest an imported refusal on bytes accepted with playback in a non-imported row does
  not block the file: it stays `heard_accepted` with a « CONFLICT for the owner » reason.
- NOTE-B: adjudication admission (`acceptance_evaluate.py`) now needs listening by the adjudicator's own role.
- Counts unchanged: pilot manifest byte-identical (sha256 `e067124b…`).

## 8. Independent review #14 N5 fix

`tools/audio-prep/teka_audio/playback.py` now checks types strictly before any rule: present timestamps must parse as
ISO 8601 (also the export time), present numbers must be real finite numbers (not strings or booleans), present
booleans must be real booleans, `decidedBy` must be an object. Any burstFlag value other than absent or a real
`false` fails closed. A badly typed row is « not played » with a `bad_timestamp` / `bad_number` / `bad_boolean`
reason, never a crash. Tests: `tools/audio-prep/tests/test_p09a.py` (SharedPlaybackReview14). Pilot manifest unchanged
(sha256 `e067124b…`); Sept–Jan workload unchanged.
