# Phase 07-D audio checks (2026-12-09)

Evidence root `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio/` (`<EV>`). Automated checks prove
files, logic, pages and playback mechanics, **never** that anything sounds right.

| Check | Command | Result | Evidence |
|---|---|---|---|
| Ledger import, owner 07-C export | `python3 -I tools/audio-prep/teka_audio/ledger_d.py --repo . --out docs/v2-phase07d/audio` | exit 0; 10 rows (5 accepter, 5 refuser), 54 pre-checked, **0 mismatches** | `DECISIONS-LEDGER.md`, `decisions-ledger.json` |
| Commons search for missing animals | scratchpad script (API, maxlag, 3 s spacing) | exit 0; 2 usable dog candidates + 1 excluded; no goat/snake | `<EV>/real-sounds/commons-search-07d.log`, `-exit.txt` |
| BigSoundBank download | not automated: antibot form, stopped (no bypass) | 7 pages to the manual list | `SOURCES-AND-LICENSES-07D.md` |
| Unit tests 07-D, host | `cd tools/audio-prep && TEKA_EVIDENCE_ROOT=… python3 -m unittest tests.test_p07d` | 23 OK, 5 skipped (voice tests need the container) | console |
| audio-prep suite, container run d-1 | `TEKA_EVIDENCE_DIR=<EV> tools/audio-prep/run-tests.sh d-1` | exit 1: 96 tests, 1 error (LedgerD test path `parents[3]` in the container), 10 skipped | `<EV>/checks/tests-d-1.log`, `-exit.txt` |
| audio-prep suite, container run d-2 (after the fix) | same, label d-2 | **exit 0: 96 tests OK, 10 skipped** (07-B.1/07-C package tests: those packages not mounted) | `<EV>/checks/tests-d-2.log`, `-exit.txt` |
| 07-D package build (container, offline) | `run-docker.sh <EV> python -m teka_audio.package_d` (nohup) | exit 0; build `29ccadee10ab8832`; 14 activities; 60 rendered, 10 reused accepted, 5 DSP placeholder; 176 package files; chien-d1 excluded | `<EV>/logs/package-d-1.log`, `-exit.txt`, `<EV>/package-manifest.json`, `<EV>/SITE-SHA256SUMS` (208) |
| Start script on 4398 | `tools/audio-prep/listening/start-listening-07d.sh 4398` | ready; 4397 untouched (pid 78749 still listening) | `<EV>/logs/server-4398.pid` |
| Site check, Playwright WebKit 27.2 | `node tools/audio-prep/listening/check-site-07d.mjs --url http://127.0.0.1:4398/ --engine webkit --out <EV>/checks/site-webkit --export07c <owner export>` | attempt 1 exit 1 (browser path not set), attempt 2 exit 1 (check-script locator bug: lazy filter moved on), attempt 3 **exit 0, 18/18 PASS** | `<EV>/checks/site-webkit*.log`, `site-webkit/` |
| Site check, Brave 158 | same with `--engine chromium --browser "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" --out <EV>/checks/site-brave` | **exit 0, 18/18 PASS** | `<EV>/checks/site-brave.log`, `site-brave/` |

The 18 site checks: no horizontal overflow at 390 px and 1280 px on both pages (screenshots); PS/MS/GS present (14
activities); before + corrected columns on all 70 narrated screens; 181 served audio files match their sha256; 9 owner
07-C real-sound decisions shown « Déjà décidé »; real recordings, voice imitations and placeholders labelled; format
rounds 1 and 2 shown; decision unlocked only after a full play and exported on the exact sha256 with rule/lexicon
versions; importing the owner 07-C export applies 0 new (9 already loaded, 60 not in this page); PS 1211-1 played in
child order to the end including the real sound; no console errors; no off-host requests.

Not run: repo typecheck/lint/app unit/integration/e2e (no app code changed); real-device playback; any listening.
