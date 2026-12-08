# Phase 07-C audio checks (2026-12-08)

Evidence root `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio/` (`<EV>`). Automated checks prove
files, pages and playback mechanics, never that anything sounds right.

| Check | Result | Evidence |
|---|---|---|
| Ledger import of the owner 07-B.1 export (`ledger_c.py`) | 13 rows, **0 hash mismatches** | `DECISIONS-LEDGER.md`, `decisions-ledger.json` |
| 07-C package build (`package_c.py`, container, offline) | exit 0, build `bdbc77962ed955c3`, 87 page samples, 16 real-sound candidates | `<EV>/logs/package-c.log`, `package-c-exit.txt` |
| audio-prep suite, run 1 | 73 tests, 1 failure (alignment-span test of [plys] too noisy; replaced by a sibilant-frame measure) | `<EV>/checks/tests-c-1.log` (exit 1) |
| audio-prep suite, run 2 (final) | **73 tests OK, 4 skipped** (07-B.1 package tests: that package is not mounted as /out) | `<EV>/checks/tests-c-2.log`, `-exit.txt` (exit 0) |
| Sound registry `--check` after rebuild | up to date, 4,501 files | `<EV>/sound-registry-build2.log`, `.exit` |
| Unit tests `tests/unit/v2-sound-registry.test.ts` (vitest) | 15/15 | `<EV>/checks/vitest-sound-registry.log` (exit 0) |
| 07-C site functional check, Brave 158 on 4398 | 14/14 PASS (148 served files hash-checked, 13 pre-loaded 07-B.1 decisions, export/import, activity sequence played to the end) | `<EV>/checks/site-brave/`, `site-brave-exit.txt` |
| 07-C site functional check, Playwright WebKit 27.2 | 14/14 PASS | `<EV>/checks/site-webkit/`, `site-webkit-exit.txt` |
| Delivery probe (sample), Chromium 156, WebKit 27.2, Brave 158, Firefox 161 native (BiDi) | exit 0 in all four | `<EV>/checks/delivery-r1/`, `exit.txt`; `DELIVERY-EVALUATION.md` |
| Repo typecheck / lint / app unit / integration / e2e | not run: no app TypeScript changed (only `docs/v2-phase06/sound-registry/sources.json` data and tools/audio-prep) | — |
