# Phase 08.2: French pronunciation control, automated speech correction and sustainable audio production (2026-12-10)

Owner order « TEKA EDU V2 — PHASE 08.2 ».
- Branch `claude/v2-phase082`, from `v2-phase08.1-candidate` (ddd2baf, verified before starting).
- Everything is local: nothing was pushed, deployed, migrated in production, published or activated.
- February 2027 is not started.
- No agent listened to audio, and no human gate was closed.

**Readiness answer: NO-GO** (see `RELEASE-READINESS.md`). The reasons:
- the human gates are open (listening, educator, rights, owner tests);
- R45 installation needs owner authorization;
- the off-site backup and the real restore drill are not done;
- the 14-day monitoring capture is not available before 2026-12-12 15:40 UTC;
- the manual-listening target is **not** met without an owner-approved sampling plan.

## What was delivered

| Area | Result | Docs |
|---|---|---|
| Owner export 2026-12-10 | Imported by sha256 into decision ledger /4: 55 decisions (28 accepted, 21 to regenerate, 6 refused), all sha matched. The « 27 » vs 28: two byte-identical COMPARE files were accepted twice. No conflict across the 117 decided sha | `audio/DECISIONS-LEDGER.md` |
| TEKA French Speech Engine | Separated layers: text → spoken text → context → expected phonemes → prosody → voice parameters → audio → independent verification. An enforced state model: acoustic PASS is never human review; production approval needs « accepter » on the same bytes | `FRENCH-SPEECH-ARCHITECTURE.md` |
| « plus » (P0) | 295 occurrences in 241 recordings, classified per occurrence. Policy `teka-plus-policy/2026.12.10-p082.1` with OQLF/TLFi sources and documented TEKA editorial choices. 0 conflicts with the 22 owner statements; 5 accepted COMPARE files stay owner questions | `PLUS-INVENTORY.md` |
| Direct phoneme control | Piper 1.5.0: TEKA encodes phoneme IDs itself. It refuses unknown symbols, asserts Piper's IDs, uses a token-based override check, and records the IDs + alignment in provenance. Phrase-final and mid-phrase hiss after [ply] is a voice-model prior, removed by plyː (+12 ms /y/) on regenerated items only | `FRENCH-SPEECH-ARCHITECTURE.md`, `AUDIO-CORRECTION-REPORT.md` |
| Rule registry | `teka-rules/2026.12.10-p082.3` and lingref p082.1: plus, pas plus de/que, -er + vowel, loanwords, t-euphonic, liaisons before « et ». Request diff over 4,726 texts: 146 changed by p082.2, +1 scoped by p082.3, 0 in the 07-D set or the 07-D.1 candidates | `PRONUNCIATION-RULES.md` |
| « plus » verifier | Acoustic (frication duration/voicing + context); WavLM scores are recorded but never decide. Owner held-out: 8/8 caught, 1/22 false rejection. Challenge held-out without pre-declared uncertain labels: false acceptance 0/18, false rejection 0/14. [plyz] is not separable, so it stays human | `CALIBRATION-RESULTS.md` |
| Selective regeneration | 231 items as new versions, ≤ 2 attempts (« plus » run 222; 8 unresolved Phase 08 AUTO_FAIL originals; 1 « mais‿ils » scoped fix). « plus »: 94 auto-verified, 24 uncertain. 225 bound into 93 lessons (`built_unapproved`, builder dry run 54/54); 5 refused (1 FAIL twice, 4 pilot COMPARE blocked by the byte-pinned 2026-09-03 baseline) | `AUDIO-CORRECTION-REPORT.md` |
| Listening reduction | Measured automatic reduction 0.4 %, so the 90–95 % target is not met. A sampling proposal brings listening to 977 files (~14 h instead of ~54 h) if the owner and a qualified French reviewer approve it | `MANUAL-REVIEW-REDUCTION.md` |
| Review pages | Focused queue and comparison on port 4399 (WebKit/Brave 19/19); 4397/4398 unchanged | §URLs |
| Release readiness | R45 signed upgradeable release mode (local). R61 backup guard + recovery broker extended to V2 (lab 168/168, rollback-0031 169/169). Lesson reconciliation with 08.2 results: 228 include / 73 replace (0 ready) / 17 exclude | `RELEASE-READINESS.md` |
| Monthly pipeline | Playbook section: the speech engine, policy, verifier and selective loop apply to February 2027 onward and to future grades | `TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md` |

## URLs (local)

| What | URL |
|---|---|
| Application | http://127.0.0.1:4500 |
| Comparison page | http://127.0.0.1:4399/comparaison.html |
| Focused listening queue | http://127.0.0.1:4399/verification.html |
| Phase 08 audio page (unchanged) | http://127.0.0.1:4398/controle.html |

## Paths

- Docs: `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase08.2/`.
- Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/`, with subfolders:
  - `owner-export/`, `speech/`, `challenge/`, `verifier/`, `readiness/`, `final/`;
  - the pinned verifier copy is `verifier/pinned-aeb82d9/`.
- Models: `/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models/` (outside Git; identities in `MODEL-IDENTITIES.json`).
