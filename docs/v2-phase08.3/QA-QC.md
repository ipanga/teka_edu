# Phase 08.3: QA/QC

**Claude Code technical verdict: PASS WITH BLOCKERS for the phase work.**
- Release readiness: **NO-GO for production; CONDITIONAL GO to prepare the first pilot** (conditions in `README.md`).
- No human, rights, educator, device or production gate was closed by an agent.
- No agent listened to audio.

## 1. Final checks on the integrated branch

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/final/chain-2/`. Run at HEAD `61a83da`, after all
three streams and every fix round were merged. The chain ran under the shared heavy lock.

| Check | Result |
|---|---|
| `tsc --noEmit` | exit 0 |
| eslint `scripts/v2/package-builder` | exit 0 |
| Builder vitest: all 8 files that reach `assemblePackage` | **78/78** |
| Audio-prep suite, Docker (speech engine, rules, ledger, adoption, names, reuse) | **194 OK** (15 skipped) |
| Risk/acceptance unit tests (`tools/audio-qa`) | **53 OK** |
| `test_teka_release.py` | 92 OK |
| `test_workflows` / `test_v2_tooling` | 19 OK / 40 OK |
| Backup `run_all.py` / `test_db_recovery_unit` | 139 OK / 64 OK |
| Release-candidate tests (reconcile, status builder, historical scan) | 22 OK |

Chain 1 ran at `9934518`, before the review-5/6/7 fixes, and found two failures:
- the `v2-p082-media-store-install` suite failed: the fixture lacked the guard lists. This was review #6 MAJOR-1;
- an acceptance test failed because a manifest stored an absolute path.

Both were fixed, and chain 2 is the run that counts.

**Reused, not rerun:**
- The application code is unchanged since `83cae6a`, so the 08.2 final-chain results still apply:
  - unit 1842; integration 964/28 skipped;
  - V1 e2e 85; family e2e;
  - 318/318 lessons played.
- Why that is valid: `git diff 83cae6a HEAD -- src tests/integration tests/e2e* public package.json package-lock.json next.config.*` is empty.

**Phase-specific runs** (stream evidence, self-checked):
- Page Playwright: 56/56 in WebKit (all 2,178 files hashed) and in Chromium (436 sampled files hashed).
- Build of the 97 corrected editions: 54/54 steps.
- Publication: 97/97 as corrections.
- Chromium play: 207/207 editions.
- Recovery labs: LOST-SOURCE 52/52; total-loss 110/110 on run 2, after 109/110 on run 1 because Docker state changed on
  the shared machine. Both used a substitute node image.
- Reconciliation r5 run-5: identical to run-4.

## 2. Independent reviews (fresh-context sessions)

The reviewers could not write files, so each `FINDINGS.md` was saved by the coordinator from the reviewer's report.

| # | Scope | Result | Fixes |
|---|---|---|---|
| 1 | Post-review 08.2 changes: phoneme validation, s/z, versioning, regeneration and binding, reconciliation, backup and signing | 0 BLOCKER, 1 MAJOR (M1: 40 ambiguous legacy refs missed by `load_legacy`), 6 MINOR, 9 NOTE | M1 by the historical pins (R9/R10), m4 R10, N2 shallow clone; m1, m3, m6, N4, N5 in speech. m2 is open (TD-55) |
| 2 | Sampling plan, revision 1 | MAJOR-1: sound-critical clips were in A/B | Classifier 1.1.0 |
| 3 | Sampling plan, revision 2 | MAJOR-A: defects ignored; MAJOR-B: latest decision won across listeners | Evaluator v2 |
| 4 | Sampling plan, revision 3 | 0 MAJOR, 6 MINOR (the ledger rule hid the « plus » cause, among others) | « plus » to full listening, freeze v3, adjudication, identity stamps, registry |
| 5 | Revision 4 | 0 MAJOR, 3 MINOR (re-roll before commit, ledger drop by import id, reviewer name) | Revision 5 |
| 6 | Release stream | 0 BLOCKER, 1 MAJOR (a builder test suite skipped silently), 5 MINOR | All fixed: list extended to 82 refs, owner-export check, read-only linked roots |
| 7 | Revision 5 | 1 MAJOR (re-roll by rewriting history), 2 MINOR | Revision 6: reflog search, owner-held draw anchor, strict stamps, ledger lookup by sha |

**Not independently reviewed:**
- the revision-6 changes (review #7 fixes);
- the release fixes `0cf888d..661b37c` (review #6 fixes).

Both are self-checked with new tests, and both passed chain 2.

**Stated limit:** a local git repository cannot prove that no re-roll happened through history rewriting or a separate
clone. The control is the draw anchor that the owner records outside the repository before listening.

## 3. Verdict per order section

| § | Requirement | Status |
|---|---|---|
| 1 | Resume from ffee084; dedicated branch | Done |
| 4 | Contextual « plus », COMPARE5 comparison, no silent overwrite, plyː before/after, one bounded s/z probe | Done. COMPARE and plyː are waiting for owner listening. s/z is not reliable and stays human |
| 5 | Risk categories A–D, statistically defensible sampling proposal, frozen population and seed | Done, as a **proposal**. Approval by the owner and a qualified reviewer is pending, and no definitive draw exists |
| 6 | Name dictionary and page, the 433, checksum dedupe and reuse | Done. The 6 names are pending; 0 files move without phoneme ids |
| 7 | Improved 4399 page, scenarios | Done. The page is served on 4399 |
| 8 | Reconcile 228/73/17 and 231/225; GS edition 3; 16 missing sounds; TD-52 cannot enter | Done (r5, edition 3 built and played locally, options documented, guards) |
| 9 | Independent review, labs, 70 vs 92, corrected editions played | Done (7 reviews; the labs used a substitute image) |
| 10 | Gates prepared, not executed; R50 not before 2026-12-12T15:40Z | Prepared; nothing executed |
| 11 | Pilot proposal, not activated | Done |
| 12 | Docs, canonical updates, checkpoint | Done |

## 4. Open items and blockers

The debt items are in `DEBT-REGISTER.md`.

**Human gates:**
- listening;
- the educator, including the D definition;
- rights;
- supervised device tests;
- owner acceptance.

**Owner decisions:** listed in `GUIDE-PROPRIETAIRE-08.3.md` §4.

**Operational gates:**
- R45 installation;
- the OVH off-site backup and the restore drill;
- the R50 14-day capture, not before 2026-12-12T15:40Z;
- validation of the monitoring queries;
- WebKit and device play of the corrected editions.
