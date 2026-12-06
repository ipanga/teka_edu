# Phase 06: child player layout corrections D1–D5

Owner authorization (2026-12-06): corrections D1–D5. The Phase 01 visual identity stays the same (colours, typography,
borders, shadows, buttons, cards, Oka, layout direction). Each fix is the smallest change at component level. No French
vocabulary or instruction was shortened.

Branch `claude/v2-p06-ui-d1d5` (worktree `/Users/Apple/.codex/worktrees/teka-v2-ui/teka_edu`), based on the Phase 06
integration candidate `dc389d9`. Local commits only, not pushed. Not deployed. The verification ran on localhost only,
against the disposable `teka_test_v2_december_r2` database (66 December lessons, fixture class) on port 4393.

## Defects: cause and fix

| # | Defect | Cause | Fix |
|---|--------|-------|-----|
| D1 | Cards of a tall sorting board partly hidden above the scroll area (12-09 GS, 12-10 PS/MS, 12-28 PS, 12-30 PS/MS, 12-31 GS), also after « Réessayer » | `.teka-phase01 .step` is a column flexbox with `justify-content: center`, inside the `overflow: auto` `section.stage`. When the step is taller than the stage, centring pushes the top part above the scroll origin, where scrolling cannot reach it. | `phase01.css`: `.step { justify-content: center; justify-content: safe center; }`. Content that does not fit now overflows downwards, where the stage scrolls. When it fits, nothing changes. Engines without `safe` in flexbox ignore the second declaration and keep the old behaviour (Playwright WebKit 27.2 supports it). |
| D2 | Hover flicker loop at a card's bottom edge | `.option:hover` lifts the card −5 px and `.discover-card:hover` lifts it −4 px. A pointer resting on the bottom edge then falls outside the lifted card, the hover ends, the card drops back under the pointer, and the cycle repeats on every frame. The lift also applied under reduced motion. | `phase01.css`: a transparent, undrawn `::before` strip (`top: 100%; height: 12px`, which is at least the lift plus the bottom border) under a hovered `.option` or `.discover-card`. The strip keeps the pointer over the card, so the lift looks the same. Under `prefers-reduced-motion: reduce`, hover no longer moves the card. The press (`:active`) and `.is-out` are unchanged. |
| D3 | Guided practice at 390 px (12-04 PS ps1204-3): third picture card clipped; the pictures also spilled out of short-label cards (« le seau », « triste », « je m’arrête ») at both widths | The cards had a fixed width of 128 px (104 px on phones), but the card's single `auto` grid column could grow wider than the card. Two things made it grow: a label word longer than the card (« parapluie », « arrosoir »), and, in Chromium, the column's own sizing with the square picture. The picture and label then extended past the card border and the viewport. | `pilot.module.css`: `.guidedStep` and `button.sortItem` keep `width: 128px` (104 px on phones) and add `min-width: min-content; grid-template-columns: 100%`. A card is now never narrower than its longest word, and its column is exactly its content box. Cards with short labels look the same as before. |
| D4 | WebKit only, 390 px: the player grid was 396 px wide (6 px horizontal overflow), varying between runs | Debug capture (probe `TEKA_V2_PROBE_DEBUG=1`, before build, 12-17 PS/MS intro): the grid column was `396px`, forced by `header.player-bar` reporting a min-content of 396 px right after the 1440 → 390 resize. Its normal min-content is 294 px; 12-08 measured at rest gave 294. The overflow is transient and engine-specific. In 6 further debug runs it did not reproduce, so the exact WebKit trigger is **not isolated**. It is most likely tied to WebKit's relayout right after the resize: the 390 px WebKit screenshots of this session are often caught mid-relayout too (see Visual identity). | `phase01.css`: `.screen--player { grid-template-columns: minmax(0, 1fr); }`. The single column is exactly the screen width, whatever a row's intrinsic minimum is. Every row already wraps (foot) or scrolls (stage) on its own. |
| D5 | 12-31 GS gs1231-3: « les coquillages » wider than its 128 px card at 1440 px, overlapping « les graines »; broken mid-word (« coquillag-es ») at 390 px | Same as D3: a word longer than the fixed card. On phones, the sort label also had `min-width: 0`, which let `overflow-wrap: break-word` split the word. | The D3 card rule, plus `min-width: 0` removed from the phone sort-label rule. The card grows to fit « coquillages », and the label wraps only between words (« les / coquillages »). The label text is unchanged. |

Files changed:
- `src/components/v2/pilot-phase01/phase01.css`: new section « Phase 06 layout corrections (UI D1-D5) », marked as not part of the original (D1, D2, D4).
- `src/components/v2/pilot/pilot.module.css`: sort, order and guided card width rule (D3/D5) and the phone sort-label rule (D5).
- `tests/unit/v2-pilot-layout-css.test.ts`: new. Nine stylesheet invariants. When they were written, 6 of the 7 tests present at that point failed on the `dc389d9` stylesheets (every D1, D2 and D3/D5 test) and passed on the corrected ones. The D4 and phone-label tests were added later and were not run against `dc389d9`.
- `docs/v2-december/tools/probe-december-day.cjs`: the layout observations are now assertions (see below).

## Regression coverage

The browser probe (`docs/v2-december/tools/probe-december-day.cjs`) runs these checks on every practice screen, at
1440×900 and 390×844. It runs them again after a wrong answer and « Réessayer », on every scored activity. Every
problem counts as a **failure** of the grade, and the lesson is still played to the end so that every defect is
collected. `TEKA_V2_PROBE_LAYOUT=observe` restores the old record-only behaviour.
- no horizontal overflow, and no picture outside the viewport;
- every card (`button.option`, `button.discover-card`, `li.discover-card`) can be scrolled into the stage's visible area. When it fits, it is then fully visible, and `elementFromPoint` at the centre of its visible part is the card itself. Content above the stage's scroll origin (D1) stays unreachable and fails the check;
- every label and picture stays inside its card's border, no label word breaks inside the word (a break at an existing hyphen is allowed), and no two cards overlap;
- at 1440 px, with the pointer resting 2 px above the bottom edge of the first option, sort or order card and guided card, the card stays `:hover` for a whole second (about 60 frames, no flips). This is checked with and without reduced motion.

The e2e pilot suite (`playwright.pilot.config.ts`, `tests/e2e-pilot/`) has **no visual snapshots**
(no `toHaveScreenshot` or `toMatchSnapshot` in the repository), so no baseline was changed. That suite was not run here.
It targets its own fixture on another port.

## Verification matrix

Same probe (commit `55daf02`) for every run. "Before" is a standalone build of `dc389d9`, "after" a build of the
corrected source. Fixture day per run, local app on `:4393`. Playwright 1.64.1: Chromium 156.0.8078.4 and WebKit 27.2,
headless. Every run covers **both 1440×900 and 390×844** on every practice screen and after every « Réessayer ».
Affected set = 12-02, 12-04, 12-08, 12-09, 12-10, 12-17, 12-28, 12-30, 12-31 (PS, MS and GS each: 27 assignments).

| Run | Browser | Days | Assignments | Checks | Layout checks | Hover checks | axe | Layout defects |
|-----|---------|------|-------------|--------|---------------|--------------|-----|----------------|
| before, affected set | Chromium | 0/9 | 0/27 | 5839 | 394 | 96 | 0 | 137 |
| before, affected set | WebKit | 0/9 | 0/27 | 5849 | 394 | 96 | 0 | 162 |
| after, affected set | Chromium | 9/9 | 27/27 | 5849 | 394 | 96 | 0 | 0 |
| after, affected set | WebKit | 9/9 | 27/27 | 5849 | 394 | 96 | 0 | 0 |
| after, affected set (repeat) | WebKit | 9/9 | 27/27 | 5849 | 394 | 96 | 0 | 0 |
| after, all 22 December days | Chromium | 22/22 | 66/66 | 13808 | 904 | 198 | 0 | 0 |

Defects by kind, before → after (Chromium | WebKit): hover flicker (D2) 56 | 96 → 0 | 0; card partly above the
scroll area (D1) 18 | 18 → 0; card not fully visible when scrolled to (D1) 21 | 21 → 0; label outside card (D3/D5)
16 | 10 → 0; picture outside card (D3/D5) 23 | 10 → 0; word broken (D5, « coquillages ») 2 | 2 → 0; picture outside
the viewport (D3) 1 | 0 → 0; horizontal overflow at 390 px (D4, WebKit) 0 | 5 → 0. The 5 overflows were all 6 px:
12-02 GS intro, 12-04 PS guided, 12-08 GS build, 12-28 MS intro, 12-30 PS listen.

One non-layout failure in "before Chromium" (12-08 MS, "the run was fresh") came from an earlier run that I
interrupted, which left that lesson resumed. It is test state, not app behaviour.

The all-days Chromium pass matches the r2 baseline (66/66, 13808 checks, 0 failures, 0 axe) and adds the new layout
and hover assertions, all clean. Static checks: `npm run -s test:unit` 1532/1532 (1523 + 9 new), `typecheck` and
`lint` clean.

## Visual identity

Chromium screenshots are deterministic, so they were compared pixel by pixel (difference > 16 on any channel). Of
244 before/after screenshots of the affected set, **218 are identical**. The 26 that changed:
- **the corrected screens** (sort, order and guided cards): a card whose word was too long is now wider, so the row
  wraps differently at 390 px. Pictures and labels now sit inside their borders (see `screenshots/`);
- **D1 screens** (12-09/10/28/30/31 sort boards, 12-28 GS intro): a step that overflowed by a few px was drawn
  slightly above the stage before. It now starts at the stage top;
- **match_equal_sets 1440 px** (12-02 GS/MS, 12-17 MS): in the before shot, one card was caught in its hover lift
  (the D2 flicker, with the pointer left by the previous click). Under reduced motion, hover no longer lifts it;
- **12-08 MS home/intro**: different run state (the lesson resumed after my interrupted run), not CSS.

No colour, font, border width, radius, shadow or base card size was changed in the stylesheets. The diff adds only
alignment, minimum sizes and the transparent hover strip. WebKit screenshots were not used for this comparison: in
headless WebKit 27.2 the 390 px shot is often taken mid-relayout after the 1440 → 390 resize (a squeezed or
stretched layout in before and after alike), so its pixel differences say nothing about the CSS. The layout
assertions, which run after the layout settles, passed in WebKit.

## Not verified

- Touch devices and real phones or tablets, Firefox, and Safari on iOS/macOS outside Playwright's WebKit 27.2 build.
  On engines without flexbox `safe` alignment (older Safari), D1 keeps the old behaviour.
- Keyboard-only play and screen readers were not re-audited beyond axe, which reported 0 findings.
- D4: the exact WebKit trigger was not isolated. The fix removes the mechanism (an `auto` column growing past the
  screen), and the after runs show no overflow, but the original overflow was intermittent. Its absence in these runs
  is evidence, not proof.
- A card word wider than the whole row (none in the December content) would widen the card past the row, because
  `min-width: min-content` wins over any cap. The probe's overflow check would report it.
- All reviews here are self-review by the authoring agent, not an independent review. Human gates stay open: owner
  visual acceptance, supervised child and device tests, and French listening.

## Evidence

`docs/v2-phase06/evidence/ui-d1d5/`: `summary.json` (aggregate per run set), `summary.txt`, `reports/<set>/<day>.json`
(per-day probe reports), `screenshot-compare.json` (pixel comparison of all before/after screenshots) and
`screenshots/*-before-after.jpg` (before on the left, after on the right). Verbose logs and full-size screenshots stay
in `/private/tmp/teka-ui-d1d5/`.
