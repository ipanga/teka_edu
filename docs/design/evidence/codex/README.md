# Codex independent review: evidence index (Phase 2)

> **Reviewer status: PASS for the completed independent prototype/design review** (Codex, 2026-10-25). The review has **20 documented review categories**, all PASS. They are reviewer judgements backed by real browser use, measurements and read-only artifact checks. They are **not** 20 automated unit tests, and they are separate from Claude's own 90/90 automated self-checks in [`../self/`](../self/qa-results.json).
>
> **Owner approval: not given.** Direction A is a *proposed* recommendation. Phase 3 is not authorised.

Copied into the repository at documentation closure (design-03) from `/private/tmp/teka-phase2-audit/`. Every file, its source path, SHA-256 and pixel size are listed in [`manifest.json`](manifest.json). Images and measurement files are byte-identical copies. The review file [`checks/codex-final-review.json`](checks/codex-final-review.json) is a spacing-polished copy: its facts, counts and measurements are unchanged, it records the original's path and SHA-256, and its status label was updated at closure as Codex instructed.

## Method

- Browser: Codex's in-app browser (Chromium), used interactively ("computer use"). Fixed CSS viewports **360×800, 390×844, 768×1024 and 1440×900**, plus 320 CSS px and 640 CSS px reflow views. These are not real mobile devices.
- Reviewed build: the 27 files of `prototypes/phase2/` with the SHA-256 values listed under `reviewed_prototype_sha256` in the review file. Codex refreshed them after Claude's final 90/90 self-QA run. At closure, all 27 files on disk still match, and there is no extra file.
- Read-only artifact checks: source-traced data projection, illustration hashes and alpha, both PDFs (pypdf + Poppler raster), and the pixel dimensions of all 116 self-QA PNGs against their metadata.
- The demo state is fictional and lives in one namespaced `sessionStorage` key. Codex reset only that state afterwards and cleared its temporary viewport and reduced-motion emulation.

## The 20 review categories (all PASS)

| # | Category | Key evidence (from the review file) | Images / data |
|---|---|---|---|
| 1 | Keyboard skip and dialog | Skip link visible on Tab at (12, 12); Enter focuses `main` without a route change. The "⋯" modal keeps focus inside; Escape returns focus to « Plus de pages » | – |
| 2 | Loading and recovery | Readable loading status + skeleton at 390×844, no overflow; programme error « Réessayer » restores the 11 months | [final-loading-390.jpg](final/final-loading-390.jpg) |
| 3 | Long French and reduced motion | Stress title/goal wraps without horizontal overflow at 390 and 320 CSS px; the primary action then needs vertical scrolling. Reduced motion: 0 s animation/transition on `main` | [final-long-reduced-motion-390.jpg](final/final-long-reduced-motion-390.jpg) |
| 4 | Library filters and empty search | Audio = future/experimental; Fiches A4 = selected-level example; « xylophone » = recoverable empty state | – |
| 5 | EVAR visible selectors | GS 9 and PS 7 distinct notions under separate grouping labels; the hub EVAR link was opened and the 7 PS / 9 GS programme cards inspected, each with the broader objective as a separate context line | [final-evar-gs.json](final/final-evar-gs.json), [final-evar-programme-gs.jpg](final/final-evar-programme-gs.jpg), [final-evar-programme-gs.txt](final/final-evar-programme-gs.txt) |
| 6 | Compact completion, no false mastery | 1 851 px at 390×844 (3 956 px initially); help and second observation collapsed; three dimensions default to « Non observé »; 44 px Save visible at y 792–836; a partial save with 1 activity created 0 observations | [final-completion-390.jpg](final/final-completion-390.jpg) |
| 7 | Dashboard first viewport | PS and GS × 4 viewports: whole primary action above the tab bar/viewport edge, named materials before it. PS action bottoms 687.34 / 626.78 / 592.89 / 650.39 px; GS 723.34 / 639.53 / 641.64 / 699.14 px | [360](final/final-a-dashboard-360.jpg) · [390](final/final-a-dashboard-390.jpg) · [768](final/final-a-dashboard-768.jpg) · [1440](final/final-a-dashboard-1440.jpg) · [final-fold-measurements.json](final/final-fold-measurements.json) |
| 8 | Active phone controls and persistence | Footer 107 px at 360 and 390 with four 44 px actions; 44 px « Plus » fits at 320/360/390; at 320 the footer uses a third row (151 px) without overflow; pause survives reload on activity 2 | [final-a-active-360.jpg](final/final-a-active-360.jpg) · [final-active-measurements.json](final/final-active-measurements.json) |
| 9 | Monthly review errors, acceptance, revision | Empty correction → unique `err-sum-corr` focused; « Oui » → revision 2 accepted, stale errors cleared, `acc-h` focused; revision 3 invalidates, `rev-notice` focused; « Accent manquant » → revision 4, `corr-sent-h` focused; « Créneaux prévus (44) ». Local simulation only; production « NON » | [final-admin-correction-desktop.jpg](final/final-admin-correction-desktop.jpg) |
| 10 | Alternative direction and image composition | B differs materially (blue geometric type, numbered journey tiles); whole 3:2 family scene; « Noter » hands over to Direction A | [final-b-desktop.jpg](final/final-b-desktop.jpg) · [final-b-mobile-360.jpg](final/final-b-mobile-360.jpg) |
| 11 | Calendar and zoom-equivalent reflow | 25 Dec excluded with reason, no Start; 23 Dec eligible during the break; 16 Jan excluded; 18 Jan eligible; 640 CSS px calendar without overflow. Native keyboard zoom produced no observable change in the in-app browser and is **not** claimed | – |
| 12 | Profiles and qualitative progress | PS: 1 completed session, 3 observations, fictional entry 19 Oct; GS: 0/0, entry undefined; no name/photo/birthdate; concept, comprehension and production separate; no percentages | [final-profiles-390.jpg](final/final-profiles-390.jpg) |
| 13 | Preparation and French-first support | Goal numbers not duplicated in the AX tree; PS 45 min with 13 guided; materials, safety, printer-free and off-screen guidance; English help `lang=en` | – |
| 14 | Context-limited observation and validation | GS aquatic objective: « Démontré » disabled; saving all « Non observé » rejected with a focused error summary | – |
| 15 | Earlier lesson, immutable dates | Repeated after the form redesign: GS 22 Oct partial → planned 22 Oct, actual 26 Oct (demo), instead of 26 Oct, 1 activity, 0 observations | [final-gs-catchup-record-390.jpg](final/final-gs-catchup-record-390.jpg) |
| 16 | Small-screen resource and comparison bounds | All four B links fit at 360 (each 79×44 px); « Aperçu A4 » fits at 320 (left 35, right 285) | – |
| 17 | Baseline and accepted pedagogy preservation | Baseline `d2c3d5a673eb1e50e37e66757e3c936aeeb8ace8` (51 files) pushed normally; exact remote HEAD/ref verified; portable check 19/19 byte-identical, 57/57, 35/35; earlier regeneration 10/10 | – |
| 18 | Source-traced prototype projection | All 446 labels = approved `objective_fr`; 29 EVAR records with separate grouping (PS 7, GS 9, GS bridges 13 distinct within each group); 305 dates, 213 eligible per level, 426 slots, 24 eligible break dates | [checks/codex-projection-check.json](checks/codex-projection-check.json) |
| 19 | Native illustration provenance and derivatives | 3 originals + 9 WebP: 12/12 hashes and dimensions match; alpha 0–255 retained on the two object images; full prompts in the manifest | [checks/codex-asset-check.json](checks/codex-asset-check.json) |
| 20 | Final print and screenshot evidence integrity | Both PDFs: 1 A4 page (594.96 × 841.92 pt), three observation rows, full 45 min budget, demo stamp, safety and printer-free variant, no URL header or clipping. All 116 self PNG dimensions match metadata (56 matrix files at exactly the 4 fixed sizes, DPR 1) | [final-print-ps.png](final/final-print-ps.png) · [final-print-gs.png](final/final-print-gs.png) · [checks/codex-print-check.json](checks/codex-print-check.json) · [checks/codex-evidence-method-check.json](checks/codex-evidence-method-check.json) |

## Final captures (corrected prototype)

| Dashboard 1440×900 (PS) | Completion 390×844 | GS earlier-lesson record 390×844 |
|---|---|---|
| ![Direction A dashboard at 1440×900](final/final-a-dashboard-1440.jpg) | ![Compact completion at 390×844](final/final-completion-390.jpg) | ![Earlier lesson record](final/final-gs-catchup-record-390.jpg) |

| Dashboard 360×800 | Dashboard 390×844 | Dashboard 768×1024 | Active lesson 360×800 |
|---|---|---|---|
| ![A dashboard 360](final/final-a-dashboard-360.jpg) | ![A dashboard 390](final/final-a-dashboard-390.jpg) | ![A dashboard 768](final/final-a-dashboard-768.jpg) | ![A active 360](final/final-a-active-360.jpg) |

| B desktop 1440×900 | B mobile 360×800 | Profiles 390×844 | Loading 390×844 | Long French 390×844 |
|---|---|---|---|---|
| ![B desktop](final/final-b-desktop.jpg) | ![B mobile](final/final-b-mobile-360.jpg) | ![Profiles](final/final-profiles-390.jpg) | ![Loading](final/final-loading-390.jpg) | ![Long French stress](final/final-long-reduced-motion-390.jpg) |

Admin decision after the correction sequence (1440×900): [final-admin-correction-desktop.jpg](final/final-admin-correction-desktop.jpg). GS EVAR programme view: [final-evar-programme-gs.jpg](final/final-evar-programme-gs.jpg) (723×988). PDF rasters (990×1400): [PS](final/final-print-ps.png), [GS](final/final-print-gs.png).

## Initial captures (design-01 draft, before corrections)

Kept for history. They document the defects that Codex found and that design-02 corrected (see the report, §12). They do **not** show the current prototype.

| File | Context |
|---|---|
| [initial-fold-measurements.json](initial/initial-fold-measurements.json) | Dashboard primary action below the visible area at all 4 viewports (e.g. bottom 1 092 px vs 737 px usable at 360×800) |
| [initial-a-completion-mobile.jpg](initial/initial-a-completion-mobile.jpg) | The long completion form (3 956 px at 390×844) |
| [preview-a-desktop.jpg](initial/preview-a-desktop.jpg) (1440×1000), [preview-a-mobile.jpg](initial/preview-a-mobile.jpg) | Design-01 dashboard (banner-first layout) |
| [preview-a-preparation-mobile.jpg](initial/preview-a-preparation-mobile.jpg), [preview-a-active-mobile.jpg](initial/preview-a-active-mobile.jpg), [preview-a-active-360.jpg](initial/preview-a-active-360.jpg), [preview-a-paused-mobile.jpg](initial/preview-a-paused-mobile.jpg), [preview-a-offscreen-mobile.jpg](initial/preview-a-offscreen-mobile.jpg) | Design-01 lesson flow on phones (tall lesson footer) |
| [preview-a-calendar-holiday-mobile.jpg](initial/preview-a-calendar-holiday-mobile.jpg), [preview-a-calendar-tablet.jpg](initial/preview-a-calendar-tablet.jpg), [preview-a-programme-desktop.jpg](initial/preview-a-programme-desktop.jpg), [preview-a-gs-progress-tablet.jpg](initial/preview-a-gs-progress-tablet.jpg), [preview-a-library-mobile.jpg](initial/preview-a-library-mobile.jpg) | Design-01 calendar, programme, progress and library |
| [preview-b-desktop.jpg](initial/preview-b-desktop.jpg) (1440×1000) | Design-01 Direction B dashboard |
| [print-ps.png](initial/print-ps.png), [print-gs.png](initial/print-gs.png) | Design-01 A4 rasters (no French-production row, timing not readable on paper) |

## Limitations recorded by Codex

- No screen reader or real-device tests; Safari and Firefox not tested.
- axe-core was unavailable and was not installed. Contrast checks do not establish WCAG certification.
- Native keyboard zoom produced no observable change in the in-app browser. The 640 CSS px layout-equivalent and 320 CSS px reflow views were checked; OS text scaling was not.
- The artificial long title/goal stress state wraps without horizontal overflow but moves the primary action below the first viewport. The default PS/GS actions fit all four required viewports. This is an honest limitation, not a reason to shrink or truncate typography.
- Only fictional local `sessionStorage` is used. Real lessons, authentication, database access and production behaviour are outside Phase 2.
