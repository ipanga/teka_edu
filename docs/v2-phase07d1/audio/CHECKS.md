# Phase 07-D.1 audio checks (2026-12-09)

`<EV>` = `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio/`. Automated checks prove files,
logic, pages and playback mechanics, **never** that anything sounds right.

| Check | Command | Result | Evidence |
|---|---|---|---|
| Previously skipped package tests, HEAD 9751441 code | `TEKA_EVIDENCE_DIR=<EV> tools/audio-prep/run-tests-historical.sh h1` | exit 0: `PackageB1Outputs` 4/4 OK (07-B.1 package `/ev/phase07b1/audio`), `PackageC` 6/6 OK (07-C package `/ev/phase07c/audio`), 0 skipped | `<EV>/checks/tests-hist-h1-{b1,c}.log`, `-exit.txt` |
| same, after the rule changes | label h2 | exit 0, 4/4 + 6/6 OK | `tests-hist-h2-*` |
| Full suite, container | `TEKA_EVIDENCE_DIR=<EV> tools/audio-prep/run-tests.sh d1-1` | exit 0: 116 tests OK, 10 skipped (the same 10 package tests: `/out` = 07-D.1 dir; they ran in the two rows above) | `<EV>/checks/tests-d1-1.log`, `-exit.txt` |
| Pure tests, host | `cd tools/audio-prep && python3 -m unittest tests.test_p07d1 tests.test_p07d tests.test_text_numbers` | 50 tests OK, 8 skipped (voice) | console |
| Signatures 70 screens, old vs new rules | `<EV>/checks/sigdump.py` in the toolbox, HEAD copy vs worktree | 0 differences (signature and rule labels) | `signatures-{old,new}.json`, `signatures-compare-exit.txt` |
| espeak/plan probe before → after | `<EV>/checks/liaison.py` | exit 0 both | `liaison-probe.txt` |
| Real-sound download | `python3 -I tools/audio-prep/teka_audio/fetch_real_sounds_d1.py <EV>/real-sounds` (nohup) | exit 0, 7 files, all source SHA-1 matched | `real-sounds/fetch-d1.log`, `-exit.txt` |
| Package 07-D.1 | `run-docker.sh <EV> python -m teka_audio.package_d1` (nohup) | d1-1 exit 0 (dirty tree), d1-2 exit 0 at commit d433e97: build `31f1619535077299` (identical), 202 07-D files re-verified, 7 new, 5 placeholder screens relabelled | `logs/package-d1-{1,2}.log`, `-exit.txt`, `package-manifest.json`, `SITE-SHA256SUMS` (215) |
| Start script, 4398 | `start-listening-07d1.sh 4398` ×2, then `… 4397` | « prêt », « déjà en marche », 4397 refused; 4397 untouched (pid 97054, 07-D) | `logs/server-4398.pid` |
| Site check WebKit (Playwright 27.2) | `PLAYWRIGHT_BROWSERS_PATH=…/teka_edu-local-pg/playwright-browsers node tools/audio-prep/listening/check-site-07d1.mjs --url http://127.0.0.1:4398/ --engine webkit --export07c <owner 07-C export> --export07d <07-D test export> --data07d <07-D data.js> --out <EV>/checks/site-webkit` | attempt 1 exit 1 (zsh passed the arguments as one word; script never reached a browser), attempt 2 **exit 0, 25/25 PASS** | `site-webkit-attempt1-*`, `site-webkit.log`, `-exit.txt`, `site-webkit/` |
| Site check Brave 158 | same, `--engine chromium --browser "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"` | attempt 1 same argument error; attempt 2 **exit 0, 25/25 PASS** | `site-brave*` |

The 25 site checks: no horizontal overflow at 390 px and 1280 px on both pages (screenshots); 07-D page kept (181 file
references with identical sha256, build07d 29ccadee10ab8832); no screen re-rendered (70 compared); pre-loaded decisions
identical to 07-D; 7 new candidates with licence, source and real-vs-imitation evidence, shown and marked; 14
activities PS/MS/GS; before + corrected on 70 screens; 188 served audio files match their sha256; 9 owner 07-C decisions
« Déjà décidé »; real / imitation / « candidat de test local » labels; formats rounds 1–2; full-play unlock and 07-D.1
export on the exact sha256; owner 07-C import = 0 new; a 07-D-schema export imported and applied by sha256 (the 07-D
check’s automated test export, not an owner export); PS 1211-1 played to the end in child order with the real sound;
no console errors; no off-host requests.

Not run: app typecheck/lint/unit/e2e (no app code changed); real devices; any listening.
