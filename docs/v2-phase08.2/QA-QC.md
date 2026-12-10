# Phase 08.2: QA/QC record (2026-12-10)

**Technical verdict: PASS WITH BLOCKERS for the phase work. Release readiness: NO-GO** (see `RELEASE-READINESS.md`).
- Self-checks are not independent.
- Fresh-context reviews are AI reviews, not human approval.
- No agent listened to audio.

## Final run on `83cae6a` (merged integration of the three streams)

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/final/chain-83cae6a.progress` (script `chain-082.sh`).

| Check | Result |
|---|---|
| tsc / eslint | 0 / 0 |
| Unit | 1842 / 1842 |
| Catalog selftest | ok |
| Integration (teka_test_* DBs) | 964 passed, 28 skipped, 0 failed |
| Lab-purpose | 21/21 |
| Build | 0 |
| V1 e2e (host) | 85/85 |
| Family e2e | Chromium 2026-11-10: 23/23. WebKit 2027-01-20: 18 passed + 5 skips that depend on the day |
| 318 editions played (Chromium, every visible edition PS/MS/GS × 106 dates) | 318/318, 942 activities, 0 failed |
| Audio QA unit (models venv) | 38 OK |
| Audio-prep container suite | OK (13 skipped: historical packages not mounted) |
| Backup suites (`run_all.py --with-network-suites`) | 148 OK |
| Web release Python suites | offline_approval 37, teka_release 70, offline_qa 22, workflows 19: all OK. The readiness stream reported 92 for teka_release from its own runner; the difference in runner/discovery is not reconciled |

After the chain, the speech stream's last commits (tools/audio-prep and docs only; no app code) were fast-forwarded to `02593d9`. On that head:
- audio-qa: 38 OK;
- audio-prep container: 173 tests, OK, 13 skipped (`checks/tests-p082-02593d9*`).

The app code is unchanged since `83cae6a`.

## Stream checks

**Speech:**
- Request diffs:
  - p08.1 → p082.2: 146 changed, 0 in the 07-D set or the 07-D.1 candidates;
  - p082.2 → p082.3: exactly 1 (scoped).
- Builder dry runs: 54/54 three times (216, 224, 225 bound).
- Historical-stores check: 20 roots, 0 of the regenerated files in any root.

**Verifier:**
- Held-out ledgers: plusverify/1, plusverify/1-challenge-p082, finalsz/1, plus a post-hoc record after the pluscontext change (0 differences).
- Review page 4399: WebKit and Brave 19/19.

**Readiness:**
- R45 shell suite: 937/0.
- R45 rehearsal: 38/0.
- Recovery lab at ae2c785: 168/168 normal, 169/169 rollback-0031.
- Full integration at 4ecfd8e: 964 passed.

## Fresh-context reviews (AI, not human)

1. **Phase 08.1 round 2.** 0 BLOCKER, 1 MAJOR, 5 MINOR. The MAJOR: the « avancer un » [ʁ] fix never reached QA decisions. All were fixed (verifier c395a31; speech lingref p082.1, versions registry). The batch is unchanged at 839 / 3,839 / 48.
2. **Readiness (R45, recovery broker V2, migrations guard, reconciliation, package-builder).** 0 BLOCKER, 0 MAJOR, 5 MINOR + NOTEs. All fixed (6a9f2a9 … ae2c785), including `expected_final_tag` implemented.
3. **Speech engine + verifier.** 0 BLOCKER, 0 MAJOR, 7 MINOR + NOTEs:
   - « plus » policy spot-check: 0/40 errors;
   - the 0-diff and the held-out confusion matrices recompute exactly;
   - all fixed (speech 5f5d330 … 74ea9e4; verifier 306cbe9).

The fixes after reviews 2 and 3, and the last three speech steps (8 unresolved regenerations, scoped « mais‿ils », binding r3), have **not** had a second fresh review.

## Not verified

- **Listening:** none by a human or an agent. The plyː naturalness and the prosody presets are unheard.
- **Labels:** real labels are few (owner held-out n=8 wrong / 22 right), and challenge labels are synthetic (requested forms).
- **Not built:** acoustic verifiers for numbers, liaisons, glides, tous/fils/sens/est.
- **Not done:** educator, rights and device tests; production access; the LOST-SOURCE and total-loss labs on the V2 tree.
- **Not done:** the Académie française source was not reached.
- **Not exercised:** R45 has not been tested against a real host or the real GitHub API.
