# Phase 08.3: risk-based audio acceptance and controlled first release preparation (2026-12-10)

Owner order « TEKA EDU V2 — PHASE 08.3 ».
- Branch `claude/v2-phase083`, created from `v2-phase08.2-candidate` (ffee084, verified first).
- The work ran in three parallel stream branches, all merged here:
  - `claude/v2-p083-speech`
  - `claude/v2-p083-review`
  - `claude/v2-p083-release`
- Everything is local: nothing was pushed, deployed, migrated in production, published or activated. No key was used.
- V1 is unchanged, and V2 stays disabled in production.
- February 2027 is not started.
- No agent listened to audio, and no human gate was closed.

**Readiness answer: NO-GO for production today. CONDITIONAL GO to prepare the first controlled pilot.** The pilot can
start once:
- the pilot listening is done (about 5 h);
- the educator and rights gates are closed;
- the off-site backup and the restore drill are done;
- the R50 capture is in, which cannot start before 2026-12-12T15:40Z;
- R45 is installed;
- the owner has authorized each step.

See `RELEASE-READINESS.md` and `QA-QC.md`.

## What was delivered

| Area | Result | Docs |
|---|---|---|
| Owner export 2026-12-10 12:04 | Imported by sha256 into ledger /5: 74 rows, 0 integrity problems. **37 owner-accepted test renders were adopted byte-identical** as new versions; none was regenerated and `productionApproved` stays false. 7 accepted renders were not adopted: 2 are QA AUTO_FAIL and 5 have a request that differs from the policy | `audio/DECISIONS-LEDGER.md`, `drafts/SPEECH-STREAM.md` |
| « plus » | No rule change (0 owner/policy conflict). COMPARE5: the 5 accepted originals are untouched; [plys] candidates are on the page. Correction: `__plySEC` was plˌy, not plyː, and plyː has **never** been heard by the owner. 12 before/after plyː pairs are ready | `PRONUNCIATION-REFERENCE-DICTIONARY.md` |
| /s/–/z/ | A single pre-registered, bounded probe. Held-out: z→s on 33/36, so it is **not reliable** and those cases stay human-routed (TD-43) | `drafts/SPEECH-STREAM.md` §5 |
| Names | Dictionary `teka-names/2026.12.10-p083.1`, 6 names pending the owner, gated on the exact reference sha. The « 433 » is really 438. Approving the names alone moves **0** files, because these stored files have no recorded phoneme ids | `PRONUNCIATION-REFERENCE-DICTIONARY.md` |
| Dedupe and reuse | 4,717 distinct files for 5,005 uses. A decision is reused only if bytes, text, role and request are unchanged (`speech_state.reuse_check`, fail-closed) | `drafts/SPEECH-STREAM.md` §8 |
| Risk-based acceptance | Classifier 1.3.0, precedence D>C>B>A. Exact c = 0 hypergeometric plans, p0 = 5 %, α = 5 % per group, and a Šidák stage 2 for simultaneous confidence. Freeze v3 records population, frames, frame-content digest and ledger. The definitive draw takes a phrase-derived seed and is committed to a registry, with an owner-held draw anchor. The evaluator keeps every listener's decisions, counts any non-accept as a defect, escalates the whole group, and uses qualified adjudication. **Proposal only**; only a preview draw exists | `RISK-BASED-AUDIO-ACCEPTANCE.md` |
| Workload | Pilot: 351 files / 5.0 h in full (recommended), or 208 / 2.9 h with sampling. Sept–Jan: 1,430 / 20.3 h (stage 1), 1,686 / 23.9 h (stage 2), 4,362 / 61.8 h (all). One month ≈ 7.2 h. All at the measured 51 s per decision | `OWNER-LISTENING-PLAN.md` |
| Review page (4399) | Priority queue: pilot C+D, pilot sample, Sept–Jan. Passage, full-context and continuous playback; before/after; keys A/R/G/I with auto-advance; identity stamped on each decision; saved progress; export; filters by grade, month, risk and rule; remaining time. Playwright: 56/56 in WebKit (all 2,178 files hashed) and in Chromium (sample) | `OWNER-LISTENING-PLAN.md` §5 |
| Lessons | Reconciliation r5: **223 include / 78 replace (7 ready) / 17 exclude**; candidate set 230; 0 ambiguous refs. The TD-52 and historical guards (82 refs, each pinned or refused) stop any legacy ambiguous ref from reaching a build | `LESSON-RECONCILIATION.md` |
| 2026-09-03 GS pilot | Edition 3 built and published as a correction on a disposable DB. Editions v1 and v2, their attempts and their events are all kept. It is « replace, not ready » until 3 listenings are done | `pilot-edition/`, `RELEASE-READINESS.md` §3 |
| 16 missing-sound lessons | 25 blocked items. For each: objectives, free licensed candidates (metadata only), equivalent activities and calendar impact. No synthetic sound is called authentic | `MISSING-ASSETS.md` |
| Build and play | 97 corrected editions: builder 54/54 steps; published as corrections on a fixture DB; **207/207 editions played** in Chromium, with each of the 97 played at its published version | `RELEASE-READINESS.md` §2–3 |
| 70 vs 92 tests | 92 = 70 + 22 `test_offline_qa` tests, which the `__main__` block adds. The four release suites have 151 unique tests in all | `RELEASE-READINESS.md` §4 |
| Recovery labs | LOST-SOURCE 52/52; total-loss 110/110 (run 2). Both used a **substitute node image** | `RELEASE-READINESS.md` §6 |
| Gates prepared, not run | R45 authorization steps, OVH off-site backup, isolated restore drill, V2 backup coverage (33 tables, static check), rollback, signing, pilot monitoring queries (text only), emergency stop | `deploy/ovh/V2-RELEASE-GATES-PREPARED.md` |
| First pilot | ≤ 5 households (DB-enforced), PS/MS/GS, steps A/B/C each separately authorized, only fully approved lessons. **Proposal, not activated** | `FIRST-PILOT-PROPOSAL.md` |

## URLs (local)

| What | URL |
|---|---|
| Application | http://localhost:4500 |
| Listening queue 08.3 | http://127.0.0.1:4399/ecoute.html |
| Comparison (versions, COMPARE5) | http://127.0.0.1:4399/comparaison.html |
| References (names, plyː pairs) | http://127.0.0.1:4399/references.html |
| Earlier pages (unchanged) | http://127.0.0.1:4397/, http://127.0.0.1:4398/controle.html |

- The 08.2 page that used to be on 4399 is retired; its decisions were exported at 12:04.
- To serve it again: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/verifier/start-listening-082.sh` (stop the 08.3 server first).

## Paths

- Docs: `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase08.3/`.
- Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/`. Subfolders:
  - `owner-export/`, `speech/`, `review/`, `release/`;
  - `final/chain-1`, `final/chain-2`;
  - `review-independent{,-2..-7}/`.
- Checkpoint: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083-checkpoint/`.
- Owner guide (French): `GUIDE-PROPRIETAIRE-08.3.md`. Debt: `DEBT-REGISTER.md`.
