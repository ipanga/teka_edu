# Phase 05 browser validation (Chromium, WebKit, Firefox)

Status: **run on the current candidate**, as confirmed by the supervisor. This is not Safari or physical-device approval.

| Engine | Result |
| --- | --- |
| Chromium | 66 passed |
| Stock Firefox over WebDriver BiDi | 9 passed, all 7 mechanics |
| WebKit (Playwright) | 9 passed, all 7 mechanics |
| Playwright bundled Firefox | Fails at launch with a profile error |
| Safari WebDriver | Bounded preflight did not yield a session. Not tested |

For the required Firefox mechanics, [native-firefox.mjs](native-firefox.mjs) replaces the bundled engine. It
makes only the lighter assertions documented in its header (no axe, screenshots, media hashes or decoding,
audio or touch). Its report is a separate evidence file and does not count as the `firefox` engine in
`browser-coverage.cjs`. The [physical-device checklist](browser-device-checklist.md) remains to be done.

Desktop/mid and mobile timings are recorded in `evidence/browser-timing-result.json`.

## Representative set

Batch 3, three days, PS/MS/GS each: all 7 activity kinds on every engine.

| Day | PS | MS | GS |
| --- | --- | --- | --- |
| 2026-09-16 | sort_by_group | build_collection | listen_and_choose |
| 2026-09-17 | order_sequence | guided_practice | match_equal_sets |
| 2026-09-21 | listen_and_choose | compare_quantities | order_sequence |

## Run

From the repository root, one engine and one day at a time. The probe uses `http://localhost:4369`; the
guarded per-date scratch probe is run separately. **Never run both at once.**

The app must already serve the fixture day. The fixture is private: outside the repository, `chmod 600`,
fictional disposable accounts only. `OUTDIR` is a new, empty directory outside the repository.

```sh
TEKA_V2_PROBE_ENGINE=firefox node docs/v2-phase04/tools/probe-batch-day.cjs 2026-09-16 3 "$FIXTURE" "$OUTDIR"
```

Repeat for `chromium`, `webkit`, `firefox` and for each of the three days (9 runs). Where bundled Firefox cannot
launch, use `native-firefox.mjs` (usage in its header); the command below does not count its reports. Then:

```sh
node docs/v2-phase05/browser-coverage.cjs "$OUTDIR"
```

Only exit code 0 of the last command is a pass. Do not pipe it before reading the exit code.

- A missing browser binary fails that run. Record it as failed; do not drop the engine.
- Each run needs a fresh lesson run. A resumed run fails the grade: run it again and keep both outcomes.
  A rerun overwrites the report and screenshots of the same day and engine, so copy a failed run's files
  aside first.
- A failed grade adds `<day>-<grade>-failure[-engine].png` when a lesson page is showing. `"screenshot": null`
  in the report means nothing was captured (for example a sign-in failure, deliberately never captured).
- Keep reports and screenshots outside git. Never add traces, video, storage state, cookies or server logs.

## Not covered by the automation

Playwright's engines are not the shipped Safari or Firefox, and no interactive Safari permission is
enabled. Audio is only checked to decode, not to be heard or to autoplay. Touch, audio interruption,
offline/online, parent sign-in by hand, resume after interruption and parent return are covered by
[browser-device-checklist.md](browser-device-checklist.md).
