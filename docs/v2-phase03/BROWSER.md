# TEKA V2 Phase 03: family pilot browser suite

Status: **authored, never run.** No shell was available while it was written, so nothing has been
typechecked, linted or executed. Codex runs it separately and checks the output.

| Piece | File |
|---|---|
| Dedicated Playwright config | `playwright.pilot.config.ts` |
| Spec (4 tests) | `tests/e2e-pilot/pilot.spec.ts` |
| This note | `docs/v2-phase03/BROWSER.md` |

No app or source file was changed. The spec reuses these files read-only:
- `tests/e2e/support/secrets.ts`: redaction and `secretStep`.
- `src/components/v2/pilot/copy.ts` and `src/components/v2/pilot-family/copy.ts`: exact control names and texts.
- `src/shared/contracts/v2/pilot-transport.ts`: API paths and the `pilotChildViewWire` parser.
- `src/server/config/cookies.ts`: `SESSION_COOKIE`.
- `content/v2/pilot/*.json`: the authored descriptors.
- `@axe-core/playwright`.

`playwright.pilot.config.ts` is not in `tsconfig.json` `include`, so `tsc` does not check it. It
is typed and Playwright still compiles it. Adding it to `include` is a one-line change that this
task was not allowed to make.

## What the app must be

The suite does not start a server. It expects an already running local app at
`http://localhost:4363`. A different origin can be set with `TEKA_V2_PILOT_BASE_URL`, but it must
be an http loopback origin.

The app must run with:
- `TEKA_V2_FOUNDATION=fixture`.
- `TEKA_ENV` set to `test` or `ci`.
- A disposable local database (`teka_test_*` or `teka_e2e_*`).
- `APP_ORIGIN` equal to the base URL.

The database must have:
- migration 0025;
- the pilot toggles (`published_read`, `family_read`, `family_progress`, and `family_enrollment_write` for placement);
- the three pilot editions published and routed to the fixture day `2026-09-03` for PS, MS and GS.

Media are optional. Without them, the speaker controls are disabled and the French text is shown.

## Private fixture

`TEKA_V2_FAMILY_FIXTURE` is the absolute path of a JSON file:

```json
{ "email": "…", "password": "…", "cookie": "… or null", "household": "… or {…}",
  "children": [ { "id": "<uuid>", "grade": "PS", "placed": true },
                { "id": "<uuid>", "grade": "MS", "placed": false },
                { "id": "<uuid>", "grade": "GS", "placed": true } ] }
```

The config and the spec both refuse a fixture unless all of these hold:
- the path is absolute and the file name is a plain `*.json`;
- the file is outside the repository;
- it is a regular file of at most 64 KiB;
- on POSIX, it is not readable by group or others (`chmod 600`);
- it lists exactly one child per grade.

`cookie` is either the value of `teka3e.session_token` or `teka3e.session_token=<value>`. If it is
absent or the server refuses it with 401/403, the suite signs in for real with `email` and
`password` through the app's own `POST /api/v1/auth/sign-in/email` (same-origin JSON, `Origin`
header). This happens once per worker, so at most once per browser project. Accounts with a second
factor are not supported.

### Privacy

Before any value is used, it is registered with `tests/e2e/support/secrets.ts`:
- password and cookie are registered as secrets;
- email, household strings and child ids are registered as private;
- each child's displayed name is registered when the page shows it.

What gets printed or recorded:
- Every phase runs in `secretStep`, so errors are redacted before Playwright records them.
- Assertions on private data compare booleans only.
- Navigation to a child goes through a link marked in the page (`data-e2e-pilot-target`).
- API reads use `page.evaluate(fetch)`, so no id appears in a step title.
- The sign-in body goes through `context.request`, so it is never in a step title.
- Trace, screenshot and video are off. `PLAYWRIGHT_NO_COPY_PROMPT=1` keeps the page snapshot out of
  `error-context.md`.
- The authenticated state stays in memory; nothing is attached.

## Commands

Run these from the worktree root, with the app already running:

```sh
chmod 600 /ABS/PRIVATE/DIR/teka-v2-family.json

# Default: bundled Chromium, 1280x800
TEKA_V2_PILOT_BROWSER=fixture \
TEKA_V2_FAMILY_FIXTURE=/ABS/PRIVATE/DIR/teka-v2-family.json \
npx playwright test -c playwright.pilot.config.ts

# One grade
TEKA_V2_PILOT_BROWSER=fixture TEKA_V2_FAMILY_FIXTURE=/ABS/…/teka-v2-family.json \
npx playwright test -c playwright.pilot.config.ts --grep "MS, keyboard"

# Firefox / WebKit only when requested (browsers must be installed: npx playwright install firefox webkit)
TEKA_V2_PILOT_BROWSER=fixture \
TEKA_V2_PILOT_BROWSERS=chromium,firefox,webkit \
TEKA_V2_FAMILY_FIXTURE=/ABS/…/teka-v2-family.json \
TEKA_V2_FAMILY_FIXTURE_FIREFOX=/ABS/…/teka-v2-family-firefox.json \
TEKA_V2_FAMILY_FIXTURE_WEBKIT=/ABS/…/teka-v2-family-webkit.json \
npx playwright test -c playwright.pilot.config.ts

# Another viewport
TEKA_V2_PILOT_VIEWPORT=768x1024 …
```

Optional variables:
- `TEKA_V2_PILOT_BASE_URL` (default `http://localhost:4363`).
- `TEKA_V2_PILOT_BROWSERS` (default `chromium`).
- `TEKA_V2_PILOT_VIEWPORT` (default `1280x800`).
- `TEKA_V2_FAMILY_FIXTURE_<PROJECT>` gives a project its own fixture file.

Execution settings:
- 1 worker, serial, `retries: 0`, `forbidOnly`.
- Test timeout 300 s, expect timeout 15 s.

Outputs, all under `test-results/v2-pilot-browser/`:
- `report.json`: the JSON reporter.
- `summary-<project>-<preflight|PS|MS|GS>.json` (mode 0600): counts, enums, HTTP statuses and axe
  rule ids/impact/node counts only. The same line is printed as `[teka-v2-pilot] {…}`.
- `artifacts/`: the output directory. It stays empty because no media are produced.

## Fixture reuse across runs and projects

Nothing is deleted. Each grade test first reads the plan's stored run, then:

| Stored run | Action before the full lesson | Summary `freshVia` |
|---|---|---|
| none | « Commencer » (expects `201`) | `start` |
| complete | « Recommencer » (replay) | `replay` |
| in progress | « Reprendre » (`200`), finish with correct answers, then « Recommencer cette leçon » | `finish-then-replay` |

Every test ends with a **replay run left in progress** at the first introduction. The next run or
project therefore takes the `finish-then-replay` path. Placement happens only when the child has no
V2 placement. A child already placed at **another** grade is a failure: the suite never changes an
existing placement. A child marked `placed: true` without its V2 placement is also a failure.

**Expected failure under the authored storage:** `docs/v2-phase03/FAMILY_API.md` mismatch 1. 0025
`lesson_attempt_start_key UNIQUE (enrollment_id, edition_id)` makes every replay
`409 version_conflict / replay_unavailable`. Until storage relaxes that key, the outcomes are:
- On a fresh fixture, every grade test fails at its final replay step. The message is
  `replay open … HTTP 409 version_conflict [replay_unavailable]`. Everything before that step has
  been verified by then.
- On any reuse of that fixture, a grade test fails at the start, when it tries to replay.

Use a fresh fixture per run or per project until the key is relaxed. This is a reported failure,
not a gap in the test.

## Tests and assertions

All control names and texts come from the app's copy modules. All answers come from the authored
descriptors: the correct choice, the misplaced item, and the most or fewest group.

### preflight
- The fixture and the three authored descriptors are valid.
- Authentication works, and the authenticated `GET /api/v2/foundation` is `200` with
  `capability: v2_foundation`, `mode: fixture` and `catalog.ready: true`.
- `/app/pilote` (h1 « Pilote V2 : le jardin d’Oka ») lists each fixture child **exactly once**.
- Axe and structure checks pass on the entry list.
- For each child, the view parses with `pilotChildViewWire`, and `enabled`, `access.canWrite` and
  `date.day == 2026-09-03` hold.
- A child marked `placed` has its V2 placement for its grade.
- Placement sources and plan-run states are counted.

### Common to PS, MS and GS
1. **Entry → child page:** the child page is opened through the input mode being tested, and its
   pathname is `/app/pilote/<id>`.
2. **Placement:**
   - The view must be enabled, writable, and on the fixed day.
   - If the child is unplaced, the owner form (« Choisir le niveau pilote ») is used through the
     input mode. The test expects the POST to `/api/v2/foundation/children/<id>/enrollment` to be
     2xx, then « Niveau pilote enregistré. » (or « …déjà enregistré. »), then a stored
     `v2_enrollment` of the grade.
   - Either way, the placement text « <Grade>, choisi pour le pilote. » must be shown.
3. **Plan and content:**
   - The authored `titleFr` is one of the day's plans, with the authored activity count.
   - The served lesson equals the authored descriptor: title, summary, every activity's texts and
     answer shape. Only the differing field paths are reported.
4. **Fresh run:** see the table above. The page ends on « Découverte » « Activité 1 sur N », and
   the server snapshot is `intro` at index 0.
5. **Completion:**
   - « Séance terminée » is focused.
   - The page shows « Bravo pour ta séance ! », the lead text, the authored `parentSummaryFr`, the
     list of the authored `promptFr` in order, and the note.
   - No progress text remains.
   - Axe passes.
   - On the server, the snapshot is `complete` and the newest history entry is `complete` with
     `completedAt`.
   - After **reload**, the completion screen is shown again.
6. **Replay, a separate attempt:**
   - The open POST is 2xx and the page shows « Découverte » 1/N.
   - History grows by **exactly 1**. The newest entry has `replay: true`, `completedAt: null` and
     stage `intro`; the previous entry stays `complete`.
   - The server snapshot is the replay's. After a reload, the replay's introduction is shown again.
7. **Exit:**
   - Child exit (« Arrêter pour aujourd’hui »): the plan reads « En cours : activité 1 sur N » with
     « Reprendre ».
   - Parent exit (« Espace parent »): the pathname is `/app/enfants/<id>`.
   - In both cases, the server plan run is `intro` at index 0.

Player assertions use the region « Lecteur d’activités »:
- Progress is the screen-reader text « Activité i sur N ».
- Stage headings are « Découverte », « À toi ! », « On essaie encore » and « Bravo ! ».
- Intro text is checked in the `figcaption`.
- Stored transitions move the focus: to the practice heading after « Commencer », to the feedback
  heading after an answer, to the next introduction after « Continuer », and to the completion
  heading after « Terminer ».

### PS: pointer (`les-mots-du-jardin`, listen_and_choose)
- Activity 1:
  - The speaker « Écouter » is `idle` on arrival. Without media it is `aria-disabled`, with
    « Pas de son pour ce passage… ». Availability is counted.
  - Axe passes on the intro.
  - « Aide »: `aria-expanded` goes false → true → false, and `helpFr` is shown, then hidden.
  - **Retry sample:** a wrong choice gives « On essaie encore » (focused) with `retryFr`, and axe
    passes. « Réessayer » closes it, then the correct choice gives « Bravo ! » (focused) with
    `positiveFr`, and axe passes.
- Activity 2:
  - **Reload** at the introduction, and again in practice: the same stage and index are shown
    again.
  - **Pause:** « Arrêter pour aujourd’hui ». The plan shows « En cours : activité 2 sur 3 », the
    server says `practice`/index 1, and axe passes on the plans.
  - « Reprendre » (POST `200`) brings back the practice stage, then the correct answer.
- Remaining activities, then « Terminer ».
- Replay from the plans (« Revenir aux leçons du jour », « Terminée », axe, « Recommencer »).
- Then the **parent exit**.

The speaker's Pause/Resume is **not** exercised: whether it works depends on how long a clip plays
(that would make the test timing-dependent) and on media this tree does not serve yet
(FAMILY_API.md mismatch 6). Here, "pause" means the child pause/exit and resume.

### MS: keyboard only (`le-panier-d-oka`, sort_by_group)
- Every control is reached with real **Tab / Shift+Tab** traversal, bounded at 150 presses. WebKit
  uses `Alt+Tab`, and Firefox runs with `accessibility.tabfocus=7`.
- Buttons and links are activated with Enter. Radios use arrows and Space.
- Owner placement uses the keyboard when the child is unplaced.
- Activity 1 (**retry sample**):
  - Each item is picked with Space (`aria-pressed=true`) and placed with Enter. The first item goes
    to the wrong group.
  - After each placement, the focus is asserted on the next unplaced item, or on « Vérifier » after
    the last one, and « Toutes les images sont rangées. » is shown.
  - « Vérifier » gives « On essaie encore » (focused), and axe passes.
  - « Réessayer » puts the focus back on the first group target. The placements are kept.
  - The misplaced item is picked (« Remettre avec les images à ranger » appears) and moved to its
    group. The focus goes to « Vérifier », then « Bravo ! ».
- Activity 2: **Escape** puts a picked item down (`aria-pressed` true → false), then a correct sort.
- Activity 3: a correct sort, then « Terminer ».
- Replay **from the completion screen** (« Recommencer cette leçon »), then the child exit.

### GS: touch, or keyboard as fallback (`les-coquillages-d-oka`, compare_quantities)
- Touch (`tap`) is used when the context was created with `hasTouch` (Chromium, WebKit) and
  `navigator.maxTouchPoints > 0`. Firefox, or a browser without touch, uses the keyboard path. The
  summary records which input was used.
- On every activity, for each group:
  - **Quantity drawings:** exactly `quantity` marks (`<image>` or `<circle>`), and an accessible
    description starting « <quantity> fois la même image ».
  - Across groups: the same `0 0 100 100` decorative canvas (`aria-hidden`), one identical item
    size, the same rendered canvas size (±1 px), and the same classes before any answer.
- Activity 1: axe passes. **Retry sample:** choosing the opposite extreme gives « On essaie
  encore », then « Réessayer », then the correct group gives « Bravo ! ».
- Replay from the plans, then the child exit.

### Accessibility checks (each scan)
- axe-core with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` reports no
  violations.
- The page has exactly one `h1` and one `main`, `lang` is `fr*`, and there is no horizontal
  overflow.
- Only rule ids are kept.

## Flake rules followed

- No `waitForTimeout`, polling loop or retry anywhere.
- Waits are web-first assertions, `waitForURL` and `waitForResponse` predicates, and bounded Tab
  traversal.
- Every UI change asserted is the rendering of a **stored** server answer: the player shows only
  the snapshot the server returned.
- `reducedMotion: reduce` is on and service workers are blocked.
