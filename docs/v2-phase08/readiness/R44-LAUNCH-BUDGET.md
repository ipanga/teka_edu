# R44: launch budget, local measurement (Phase 08 relfix, 2026-12-09)

Budget (QAQC Q8): under 10 Mbps / 100 ms, p75 ≤ 2 s from the « Jouer » click to the first usable activity, and
≤ 1 MiB transferred through the first playable step, prompt audio included.

**Result: NOT MET as written.** The network and render part is well inside the budget. Two things miss it:
- time: the 07-D.1 rule « listen to the instruction to its end before answering »;
- bytes: uncompressed WAV prompts and large WebP pictures.

## Setup
- Build: standalone `next build` of commit `4fc0fc7`, served on localhost:4830 in fixture mode (`TEKA_V2_PILOT_FIXTURE_DAY`).
- Database: disposable `teka_test_p08relfix_perf`, a pg_dump clone of the owner preview database, which was only read. The clone is now dropped.
- Account: the fictional account `parent.exemple@exemple.test`.
- Browser: Playwright Chromium 156.0.8078.4. Throttling by CDP `Network.emulateNetworkConditions`: latency 100 ms, 1.25 MB/s down and up.
- Viewport 1280×800, reduced motion. Only same-origin requests are allowed.
- Tools:
  - `docs/v2-phase08/readiness/tools/perf-instance.sh` (build, clone, start, stop, drop);
  - `docs/v2-phase08/readiness/tools/launch-budget.cjs` (the measurement).
- Sampling:
  - 3 days (2026-09-10, 2026-11-12, 2027-01-14) × PS/MS/GS × 3 repetitions;
  - 27 samples cold (new context, cache and cookies cleared) and 27 warm (same context, page reloaded);
  - 0 failures.
- Before each sample, the child's runs of the day are deleted on the disposable DB, so each sample opens a fresh run.
- Not done:
  - CPU throttling;
  - real devices and real networks;
  - production or staging;
  - Firefox and WebKit.

## Results (ms; p50 / p75 / max over 27 samples)
| Metric | cold | warm |
|---|---|---|
| Click → introduction usable | 203 / 207 / 244 | 199 / 204 / 214 |
| Click → first activity visible | 408 / 416 / 452 | 410 / 413 / 421 |
| Click → instruction audio playing | 688 / 769 / 934 | 666 / 714 / 938 |
| **Click → answers usable (Q8 "first usable")** | 2565 / **4811** / 6250 | 2569 / **4673** / 6227 |
| Bytes through answers usable | 166558 / 251958 / 330930 | same |
| Bytes until network quiet (Q8 bytes) | 282209 / 330930 / **1171265** | same |

The "Commencer" step counts with zero think time. Cold and warm are equal because:
- media is served `Cache-Control: private, no-store` (`src/server/v2/pilot/media.ts:551`, a deliberate privacy choice);
- the run API is POST.

## Top contributors
1. **Answers wait for the clip to end** (PilotPlayer.tsx assessment policy; the activity is `audio_dependent`).
   - For every audio-dependent sample, (answers usable) − (audio playing) equals the clip's length (for example 241295 B of WAV = 5.5 s).
   - In 5 of the 9 day×grade combinations the first activity is audio-dependent.
   - Visual activities are usable at about 420 ms.
2. **Uncompressed WAV prompts.** The files are PCM 16-bit mono at 22.05 kHz, about 44 KB per second. These are the largest items in 7 of 9 combinations (71–241 KB).
3. **Pictures of about 335 KB each.** On 2026-11-12 GS, three WebP pictures and one WAV make up the 1.17 MiB. This is the only combination over 1 MiB.
4. **No browser cache for media** (no-store). Warm launches re-download everything.

## Proposed fixes (not applied: media pipeline, privacy and pedagogy decisions, not small code fixes)
- **Owner/QA decision on the time metric.** Should Q8 count only to "first activity visible + instruction playing" (p75 ≈ 0.77 s, MET)? Or include the deliberate listening time? If it includes listening, the budget must be the clip's length plus 2 s.
- **Prompt audio in Opus or AAC** instead of WAV.
  - Expected size: about 6–10 times smaller.
  - Must be listened to again per `TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md`.
  - Needs a media manifest rebuild.
- **Picture budget**: about 120 KB per WebP picture at the displayed size, checked by the media validator.
- **Media caching** (`private, max-age` with the existing sha256 ETag) is possible, but needs a security review. Media is served under a per-child grant.
- **Known measurement gap:** for visual activities, "usable" here means the answer buttons are enabled. The pictures may still be loading at that moment (2026-11-12 GS: they arrived after). A picture-decoded check is a follow-up.

## Evidence
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/relfix/r44/`:
- `days/*.json` (per sample);
- `run.log`, `run.receipt` (rc 0);
- `diag-2027-01-14-GS.txt` (request timeline);
- earlier attempts:
  - `attempt1-intro-only/` (stopped: it measured only the introduction);
  - `attempt2-unlock-only/` (no audio timing).
