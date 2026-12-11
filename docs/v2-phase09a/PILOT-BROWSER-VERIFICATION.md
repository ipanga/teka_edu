# Phase 09-A: pilot browser verification on the local canonical rig (DRAFT, app stream)

LOCAL ONLY. Disposable database `teka_test_p09a_rig` on the local cluster; it is dropped after each run. Nothing was
deployed, published or activated. All approvals in the rig are rehearsal records (« FICTIF rig 09-A »), not owner or
reviewer acceptance. No agent listened to any audio.

## What was tested (exact versions)

- **App:** standalone build of commit bb1525d. Its `src` is identical to 59bdd19, the programme feature. Build path:
  `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/app/build-2b8287c`. Served on
  http://localhost:4551 with `TEKA_V2_RELEASE=canonical_pilot`, `TEKA_V2_RELEASE_CONFIRM=invited_households_only`,
  `TEKA_ENV=test` and no fixture flags.
- **Rig database:**
  - migrations 0000–0032;
  - accepted curriculum;
  - sealed `canonical_rehearsal`;
  - V2 foundations imported and published;
  - switches `on`;
  - programme row 2026-09-01..11 with `starts_on` = the Kinshasa date of the run.
- **Lessons:** four packages built by `docs/v2-phase09a/tools/build-pilot-packages.sh` (12/12 steps exit 0) and
  published in this order, each with an exact `edition_approval`:

  | package | editions published |
  |---|---|
  | base September | 66 |
  | 09-03 edition 2 | 3 |
  | 09-03 GS edition 3 | 1 |
  | r5 corrections | 18 |
- **Check against the audio pilot manifest:**
  - manifest `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/pilot-manifest.json`,
    sha256 `eb6f9242…0585`;
  - `docs/v2-phase09a/tools/compare-manifest.py` found **27/27 slots matching**. A slot matches when the lesson key
    and edition are the same and every published French string comes from the intended source file;
  - result file: `browser-try2/manifest-compare.json`.

## Journey (one fictional household per engine, real UI, real clock 2026-12-11)

1. Registration, then e-mail confirmation through the local Mailpit, then sign-in, then household creation.
2. Operator invitation (migrator SQL; the 0026 guard and the cap apply).
3. Three children created through the form: PS, MS and GS.
4. The API reports pilot day 1 of 9 = 2026-09-01 for each grade, with the plan equal to that date's visible edition.
5. The parent zone shows « Programme pilote, jour 1 sur 9 : leçon du … ».
6. PS lesson played to « Séance terminée ».
7. MS lesson: one answer, reload, resume at the same stage and activity, then played to the end.
8. GS lesson: the first instruction clip is refused (route abort). The no-sound state appears. The route is restored,
   « Réessayer le son » is pressed, the answer is judged « correct », and the lesson is played to the end.
9. The parent progress page shows the completed lessons. The calendar shows the programme line.
10. Programme and invitation moved two weekdays back. This gives pilot day 3 = 2026-09-03, and the GS plan is
    `pilot.gs.les-coquillages-d-oka` edition 3, played to « complete ». The row is then restored.
11. Viewports 390×844, 820×1180 and 1024×1366: garden, progress, calendar and player.
12. axe-core (WCAG 2.0/2.1 A and AA) on the parent zone, garden, player, progress and calendar. Keyboard: the play
    control is reached with Tab. French-only text scan.

## Measured results (final run `browser-run4`, exit 0)

| | Chromium 1248 | WebKit 2370 | Firefox 162 (installed, BiDi) |
|---|---|---|---|
| Playwright test | passed (41.8 s) | passed (49.7 s) | passed (44.4 s) |
| account, household, invitation, 3 children | ok | ok | ok |
| day 1 = 2026-09-01 for PS / MS / GS, plan = visible edition | ok | ok | ok |
| PS lesson: activities solved / media responses / statuses | 3/3, 15, 200+206 | 3/3, 15, 200+206 | 3/3, 15, 200+206 |
| media elements `playing` / `ended` / `error` (PS) | 8 / 3 / 0 | 3 / 3 / 0 | 3 / 3 / 0 |
| MS resume after reload (same stage and activity) | ok | ok | ok |
| GS audio failure shown / recovered / answer judged | yes / yes / correct | yes / yes / correct | yes / yes / correct |
| progress page shows a completed lesson | yes | yes | yes |
| pilot day 3: 09-03 GS edition 3 completed | yes | yes | yes |
| overflow at 390, 820 and 1024 px (4 screens each) | 0 px | 0 px | 0 px |
| « C’est parti » button at 390 px | 208×64 | 207×64 | 215×64 |
| axe violations (settled page) | 0 | 0 | 0 |
| English or placeholder strings | 0 | 0 | 0 |
| play control reached with Tab; name | yes; « Jouer : Bonjour, les objets d’Oka » | same | same |

At the end of the run the rig database held 12 completed attempts and 3 in progress, 88 editions, 88 approvals,
66 visible editions and 0 non-revoked households. Each project revokes its household.

Evidence is in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/app/browser-run4/`:
- `steps.tsv` and `exit`;
- `pw-<engine>.log` and `<engine>-result.json`;
- `facts-before.json`, `facts-after.json` and `visible-window.json`;
- 21 JPEG screenshots in `shots/` (2.0 MB).

## Observations and limits (not hidden)

- **Day-3 media counter.** On the day-3 GS lesson, the media `playing` counter read 5 in Chromium but 0 in WebKit and
  Firefox, although the lesson completed. The cause was not investigated, so audio playback on day 3 is verified in
  Chromium only. Day-1 playback is verified in all three engines.
- **Unsettled axe runs.** An earlier run without network-idle and reduced motion reported `color-contrast` on progress
  (11 nodes) and calendar (26 nodes). Settled runs report 0. This most likely comes from fade-in states, but that is
  not proven.
- **WebKit page errors.** WebKit logged 73 « Fetch API cannot load … due to access control checks » page errors. They
  are aborted `_rsc` prefetches and API reads during navigation, and nothing failed visibly. Minor, not fixed.
- **Firefox page errors.** Firefox logged 7 CSP messages: « blocked an inline style (style-src-elem) ». Their source
  is not identified; it could be the app or the BiDi automation. Minor, not fixed.
- **Bundled Firefox.** Playwright's bundled Firefox (build 1555) exits at launch on this macOS, so the installed
  Firefox 162 is driven over WebDriver BiDi (`channel: "moz-firefox"`). In that mode `fill()` does not reach React
  inputs, so the spec types key by key.
- **Not verified:**
  - real devices (see `CHECKLIST-APPAREILS.md`);
  - touch input;
  - screen readers;
  - human listening to any audio;
  - slow networks other than one aborted clip;
  - production or any non-local database;
  - more than one programme day per engine apart from day 3;
  - days 2 and 4–9 played in a browser (the integration test covers days 1, 2, 3 and 6 plus clamping at API level).

## Reproduce

`docs/v2-phase09a/tools/run-browser.sh <out> <packages>/w <build> [chromium webkit firefox]`, run under the heavy lock.
