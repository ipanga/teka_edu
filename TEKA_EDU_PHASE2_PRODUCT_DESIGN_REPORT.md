# TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT

Date: 2026-10-25 · Author: Claude Code CLI (Claude Max subscription) under Codex supervision · Branch: `codex/phase2-design` (local; Phase 2 design changes **uncommitted and not pushed**).

> **Overall verdict: PASS. The Phase 2 product-design package is complete and ready for the owner's review.** Claude's self-QA passes 90/90 automated checks and 49/49 token contrast pairs. Codex's independent prototype/design review passes all **20 documented review categories**. These are three separate measures and are not added together. **Owner acceptance of Phase 2 has not been given.** Direction A « L'Atelier clair » is Codex's *proposed* recommendation, not an owner decision. Phase 3 is not authorised and not started. No monthly lesson exists.

## 1. Executive summary

Two rendered, clickable design directions were built as isolated static prototypes in `prototypes/phase2/`:

- **A « L'Atelier clair »** (proposed recommendation): all 11 required screens and the owner's workflows.
- **B « Carnet azur »** (comparison): 3 screens with a materially different composition.

The package also contains ten design documents, a review hub, browser QA tooling, Claude's self-QA evidence and Codex's independent review evidence.

Codex's first real-browser review of the design-01 draft found real defects: the dashboard action below the fold, a 3 956 px completion page, collapsed EVAR labels, a tall phone lesson footer, and others (§12). Claude corrected them in design-02 and re-ran self-QA with a corrected, fixed-viewport method. Codex then re-reviewed the corrected build in its browser and through read-only artifact checks. **Result: PASS on all 20 review categories.** This closure task (design-03) changed documentation and evidence copies only. The 27 prototype files are byte-identical to the build Codex reviewed.

| Measure | Who | What it is | Result |
|---|---|---|---|
| Self-QA | Claude | 90 automated browser checks (`tools/design/qa.mjs`), 66 audited captures, fixed real viewports | **90/90** |
| Token contrast | Claude | Token-pair arithmetic (`tools/design/check_contrast.py`), A and B | **49/49** |
| Independent review | Codex | 20 documented review categories (real browser use, measurements, read-only artifact checks); reviewer judgements, **not** automated unit tests | **20/20 PASS** |

The design-01 self-QA figure of 65/65 used a different method (full-document captures) and a different check set. It is not comparable with 90/90.

## 2. Preservation and GitHub baseline status

- **Baseline:** the first Phase 2 task created and pushed commit `d2c3d5a673eb1e50e37e66757e3c936aeeb8ace8` (51 files) on `codex/approved-pedagogy` to the then-empty private repository `ipanga/teka_edu` (normal push, no force). Codex independently verified the exact remote HEAD and branch ref (`/private/tmp/teka-phase2-audit/baseline-result.json`; [`docs/preservation/BASELINE_PRESERVATION.md`](docs/preservation/BASELINE_PRESERVATION.md)).
- **Since the baseline:** no additional commit or push. The Phase 2 design work stays local and uncommitted on branch `codex/phase2-design` (HEAD = `d2c3d5a`). No amend, no remote or settings change.
- **Accepted Phase 1 bytes intact:** `python3 tools/pedagogy/pedagogy.py check` at closure → **PASS**: 19/19 accepted files byte-identical; Phase 1 report manifest 18/18; self-validation 57/57 (output byte-identical); Codex independent checker 35/35; source PDFs verified. `git diff d2c3d5a -- docs/pedagogy TEKA_EDU_PHASE1_PEDAGOGICAL_BLUEPRINT_REPORT.md tools/pedagogy` is empty. Codex reran the same check independently with the same counts; an earlier isolated regeneration reproduced 10/10 outputs exactly.
- **Continuity files updated** (local): [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md), [`README.md`](README.md), [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/RISKS.md`](docs/RISKS.md).

## 3. Delegated Claude Code tasks

| Task | Output |
|---|---|
| Baseline preservation | Verified the accepted Phase 1 files, versioned `tools/pedagogy/`, initial commit + push (owner-authorised) |
| design-01 | Read context; derived read-only data; integrated Codex's illustrations; built A (11 screens), B (3) and the hub; tooling; 10 design docs; draft report |
| design-02 | Applied Codex's real-browser findings 1–8; regenerated derivative data only; replaced the evidence method; re-ran all checks (90/90) |
| design-03 (closure) | Copied Codex's independent evidence into `docs/design/evidence/codex/`; finalised this report, the design docs and the ledgers; moved two ad-hoc helpers to scratch; renewed the local preview; ran closure checks. No prototype code change |

Codex planned each task, reviewed the evidence and generated the illustrations. Codex does not edit prototype or application code.

## 4. Design alternatives and selected direction

Details: [`docs/design/DESIGN_DIRECTIONS.md`](docs/design/DESIGN_DIRECTIONS.md).

| | A « L'Atelier clair » (proposed) | B « Carnet azur » (comparison) |
|---|---|---|
| Palette | Warm ivory, forest/sage, restrained ochre/clay | Bright paper, ink blue, one warm accent |
| Type | Serif headings + system sans body | Geometric sans, big rounded numerals |
| Composition | Slim sidebar; **task-first hero** (title, one goal, duration, named materials, one action), whole family illustration beside it (after it on phones) | Top navigation, date masthead, numbered journey tiles, chat-bubble dialogue |
| Desktop | ![Direction A dashboard, 1440×900, Codex capture](docs/design/evidence/codex/final/final-a-dashboard-1440.jpg) | ![Direction B dashboard, 1440×900, Codex capture](docs/design/evidence/codex/final/final-b-desktop.jpg) |

**Codex's proposed recommendation: A.** It is warmer and calmer, keeps one clear action, and its paper/wood/plant language supports the off-screen promise. B's journey strip could be borrowed later. Palette adaptations made for contrast: muted text #5E6B64 → #5B6862; clay kept for non-text accents (4.22:1) with a darker clay for text.

## 5. User journey and navigation assessment

Mobile primary navigation: **Aujourd'hui / Calendrier / Progrès / Ressources**. Programme annuel sits under Calendrier and on the dashboard. Profiles are reached from the top switcher and "⋯". Administration is a separate entry with its own shell. Tonight's lesson takes two taps (Préparer → Commencer), and the first tap is inside the first viewport for PS and GS at all four viewports. Journeys J1–J8: [`docs/design/USER_JOURNEYS.md`](docs/design/USER_JOURNEYS.md).

| Journey | Claude self-check | Codex review |
|---|---|---|
| Lesson → 4 activities → observation → bilan | Pass: focus to h1; selects default « Non observé »; completion separate from observations; second session blocked | Compact completion PASS |
| Short completion at 390×844 | Pass: 1 851 px; Save in first viewport; partial save creates no observation | 1 851 px (3 956 initially); 44 px Save at y 792–836; 0 observations from a partial save |
| Pause → reload → resume; screen-away | Pass | Pause survived reload on activity 2; screen-away/Escape/focus reviewed |
| Earlier lesson instead of today's (GS) | Pass | Repeated after the redesign: planned 22 Oct, actual 26 Oct (demo), instead of 26 Oct, 1 activity, 0 observations |
| Calendar | Pass: 305 dates; 213 eligible per level (22/22/21/22/19/20/23/21/20/21/2); 25/12 and 16/01 excluded with reasons; 23/12 and 18/01 eligible | Same dates checked; 640 CSS px calendar without overflow |
| Profiles isolated | Pass | PS 1 completed session + 3 observations, fictional entry 19 Oct; GS 0/0, entry undefined |
| Observation rules | Pass | Aquatic « Démontré » disabled; all-« Non observé » save rejected with focused summary |
| EVAR notions | Pass: PS 7, GS 9 distinct labels traced to `objective_fr` | Actual selectors and the hub EVAR link: 7 PS / 9 GS programme cards with separate broader-objective context |
| Admin simulation | Pass | Empty correction → `err-sum-corr`; « Oui » → r2, `acc-h`; r3 invalidates, `rev-notice`; « Accent manquant » → r4, `corr-sent-h`; « Créneaux prévus (44) »; production « NON » |
| Direction B | Pass | Distinct; whole 3:2 family scene; « Noter » hands over to A; 4 links fit at 360 (79×44 px each) |

## 6. Implemented prototype inventory

**Direction A (11 screens)** and **Direction B (3 screens)**, with Claude's fixed-viewport captures at 390×844 (all four sizes are in `docs/design/evidence/self/screens/`):

| Id | Screen | Evidence |
|---|---|---|
| A01 | Tableau de bord | [390](docs/design/evidence/self/screens/A01-dashboard_390x844.png) · [1440](docs/design/evidence/self/screens/A01-dashboard_1440x900.png) |
| A02 | Profils des enfants | [390](docs/design/evidence/self/screens/A02-profiles_390x844.png) · [1440](docs/design/evidence/self/screens/A02-profiles_1440x900.png) |
| A03 | Présentation et préparation | [390](docs/design/evidence/self/screens/A03-lesson-overview_390x844.png) · [1440](docs/design/evidence/self/screens/A03-lesson-overview_1440x900.png) |
| A04 | Séance guidée | [390](docs/design/evidence/self/screens/A04-lesson-active_390x844.png) · [1440](docs/design/evidence/self/screens/A04-lesson-active_1440x900.png) |
| A05 | Fin de séance et observations (+ bilan) | [390](docs/design/evidence/self/screens/A05-completion-observation_390x844.png) · [1440](docs/design/evidence/self/screens/A05-completion-observation_1440x900.png) |
| A06 | Calendrier mensuel | [390](docs/design/evidence/self/screens/A06-calendar_390x844.png) · [1440](docs/design/evidence/self/screens/A06-calendar_1440x900.png) |
| A07 | Programme annuel | [390](docs/design/evidence/self/screens/A07-annual-programme_390x844.png) · [1440](docs/design/evidence/self/screens/A07-annual-programme_1440x900.png) |
| A08 | Progrès (+ observation spontanée) | [390](docs/design/evidence/self/screens/A08-competency-progress_390x844.png) · [1440](docs/design/evidence/self/screens/A08-competency-progress_1440x900.png) |
| A09 | Ressources | [390](docs/design/evidence/self/screens/A09-resource-library_390x844.png) · [1440](docs/design/evidence/self/screens/A09-resource-library_1440x900.png) |
| A10 | Administration et validation mensuelle (simulation) | [390](docs/design/evidence/self/screens/A10-admin-monthly-approval_390x844.png) · [1440](docs/design/evidence/self/screens/A10-admin-monthly-approval_1440x900.png) |
| A11 | Fiche A4 imprimable | [390](docs/design/evidence/self/screens/A11-a4-printable_390x844.png) · [1440](docs/design/evidence/self/screens/A11-a4-printable_1440x900.png) |
| B01 | Dashboard (B) | [390](docs/design/evidence/self/screens/B01-dashboard_390x844.png) · [1440](docs/design/evidence/self/screens/B01-dashboard_1440x900.png) |
| B02 | Lesson overview (B) | [390](docs/design/evidence/self/screens/B02-lesson-overview_390x844.png) · [1440](docs/design/evidence/self/screens/B02-lesson-overview_1440x900.png) |
| B03 | Active lesson (B) | [390](docs/design/evidence/self/screens/B03-lesson-active_390x844.png) · [1440](docs/design/evidence/self/screens/B03-lesson-active_1440x900.png) |

The review hub `prototypes/phase2/index.html` links every screen and QA state.

**Sample data:** **5 distinct illustrative excerpt templates on 5 dates** (PS 21, 22 and 26 October; GS 22 and 26 October), each labelled « Extrait illustratif — pas une leçon validée ». Only the two 26 October templates are fully detailed (A4 sheet, illustrations). Separately, a fictional **seed history** is cloned into the session on load or reset: DEMO-PS has 2 progress records (done 21 Oct, paused 22 Oct) and 3 observations; DEMO-GS has none. Demonstration date: 2026-10-26.

**Ten design documents** (`docs/design/`, index in [`README.md`](docs/design/README.md)): [PRODUCT_VISION](docs/design/PRODUCT_VISION.md) · [INFORMATION_ARCHITECTURE](docs/design/INFORMATION_ARCHITECTURE.md) · [USER_JOURNEYS](docs/design/USER_JOURNEYS.md) · [DESIGN_DIRECTIONS](docs/design/DESIGN_DIRECTIONS.md) · [DESIGN_SYSTEM](docs/design/DESIGN_SYSTEM.md) · [PAGE_SPECIFICATIONS](docs/design/PAGE_SPECIFICATIONS.md) · [ACCESSIBILITY_REQUIREMENTS](docs/design/ACCESSIBILITY_REQUIREMENTS.md) · [RESPONSIVE_DESIGN](docs/design/RESPONSIVE_DESIGN.md) · [ILLUSTRATION_GUIDELINES](docs/design/ILLUSTRATION_GUIDELINES.md) · [DESIGN_TO_IMPLEMENTATION_HANDOFF](docs/design/DESIGN_TO_IMPLEMENTATION_HANDOFF.md).

**Open locally (tested):** from the repository root, `python3 tools/design/serve.py --port 8765`, then http://127.0.0.1:8765/index.html (hub), `/a/index.html#/aujourdhui`, `/b/index.html#/`. The server binds to 127.0.0.1 and serves only `prototypes/phase2/`. No external network, CDN or web font is needed. Opening the files from disk (`file://`) was not tested and is not claimed.

**Tooling kept** (`tools/design/`): `build_prototype_data.py`, `optimize_assets.py`, `check_contrast.py`, `serve.py`, `qa.mjs`, `lib/audit.mjs`, `lib/browser.mjs`. Two ad-hoc iteration helpers (an old expanded-viewport screenshot helper and an overflow debugger) were moved to `/private/tmp/teka-phase2-audit/iteration-helpers/`. No evidence depends on them.

## 7. Screenshots and browser QA evidence

### Claude self-QA (automated, 90/90)

Local Google Chrome 156.0.8078.47 (headless) via the Playwright package bundled in the Codex runtime; Node v22.22.2; nothing downloaded. Evidence in [`docs/design/evidence/self/`](docs/design/evidence/self/qa-results.json): `screens/` (56 viewport PNGs: 14 screens × 4 viewports), `screens-full/` (11 full-page PNGs at 390×844), `states/` (43 viewport + 2 full-page PNGs), `print/` (2 PDFs, 2 Poppler rasters, 2 print-media renders). In total, 116 PNGs: 99 viewport, 15 full-page, 2 PDF rasters.

**Method.** Every primary matrix capture uses a **genuine fixed viewport** (360×800, 390×844, 768×1024, 1440×900, DPR 1) and captures the viewport only. The window is never resized to the document height. Full-page images are separate `_full` files. `qa-results.json` records each image's viewport width and height, DPR, kind and pixel size, and for each audited capture the control bounding boxes, fixed-bar clipping, sidebar-footer bottom, lesson-footer height, overflow, contrast, names and targets. Codex independently confirmed that all 116 PNG dimensions match this metadata, with the 56 matrix files at exactly the four sizes.

### Codex independent review (20 review categories, PASS)

Codex used its in-app Chromium browser interactively at the same four viewports plus 320 and 640 CSS px views, and ran read-only checks on the data projection, the assets, both PDFs and the evidence metadata. Index with every image and check file: [`docs/design/evidence/codex/README.md`](docs/design/evidence/codex/README.md). Codex's captures of the corrected prototype:

| A dashboard 360×800 | A dashboard 390×844 | A dashboard 768×1024 | A active lesson 360×800 |
|---|---|---|---|
| ![A 360](docs/design/evidence/codex/final/final-a-dashboard-360.jpg) | ![A 390](docs/design/evidence/codex/final/final-a-dashboard-390.jpg) | ![A 768](docs/design/evidence/codex/final/final-a-dashboard-768.jpg) | ![A active 360](docs/design/evidence/codex/final/final-a-active-360.jpg) |

| Completion 390×844 | GS earlier-lesson record | Profiles 390×844 | B mobile 360×800 |
|---|---|---|---|
| ![Completion](docs/design/evidence/codex/final/final-completion-390.jpg) | ![Catch-up record](docs/design/evidence/codex/final/final-gs-catchup-record-390.jpg) | ![Profiles](docs/design/evidence/codex/final/final-profiles-390.jpg) | ![B mobile](docs/design/evidence/codex/final/final-b-mobile-360.jpg) |

Also: [admin correction sequence](docs/design/evidence/codex/final/final-admin-correction-desktop.jpg), [loading state](docs/design/evidence/codex/final/final-loading-390.jpg), [long-French stress state](docs/design/evidence/codex/final/final-long-reduced-motion-390.jpg), [GS EVAR programme](docs/design/evidence/codex/final/final-evar-programme-gs.jpg), PDF rasters [PS](docs/design/evidence/codex/final/final-print-ps.png) and [GS](docs/design/evidence/codex/final/final-print-gs.png). The design-01 captures that documented the original defects are kept separately in [`evidence/codex/initial/`](docs/design/evidence/codex/README.md#initial-captures-design-01-draft-before-corrections).

## 8. Responsive design verification

| Check | Claude self-QA (fixed viewports) | Codex review |
|---|---|---|
| Horizontal overflow, 56 matrix captures | 0 | None observed |
| Controls outside the viewport / clipped in sticky bars | 0 / 0 (this check found the clipped A09 « Aperçu A4 » and B's scroll-only « Ressources » tab, both fixed) | « Aperçu A4 » fits at 320 (left 35, right 285); B links fit at 360 |
| Dashboard action above the fold, PS/GS × 4 | 8/8 | PS 687.34 / 626.78 / 592.89 / 650.39 px; GS 723.34 / 639.53 / 641.64 / 699.14 px |
| Phone lesson footer | 107 px at 360 and 390 | 107 px; four 44 px actions; 151 px with a third row at 320, no overflow |
| Desktop sidebar footer at 1440×900 | ≤ 880 px in all 10 sidebar captures (was 913) | – |
| 320 CSS px, 11 A screens | 0 overflow, 0 clipped controls | Long French at 320 wraps without overflow |
| 640 CSS px | DPR 2, 11 A screens: 0 overflow. A **layout/zoom-equivalent** test, not native zoom | 640 CSS px calendar viewed, no overflow. Native keyboard zoom produced no observable change in the in-app browser: **not verified** |
| Long French stress title | Wraps; action below the fold at 360×800 (866 vs 737 px) | Wraps at 320/390; action needs vertical scroll |

Not tested: real devices, Safari, Firefox, Android, native zoom, OS text scaling.

## 9. Accessibility results (not a certification)

- **Claude self-QA (automated + visual):** 49/49 token contrast pairs; 0 rendered text nodes below 4.5:1 / 3:1 over 66 audited captures; 0 unnamed controls; 0 missing alt; one `h1` and one `main` per page; `lang=fr`, with English help in `lang=en`; `aria-current` on the active destination; 0 controls below the **AA 24 px minimum** (SC 2.5.8; inline text links excepted); 0 primary controls below the **44 px design preference** (a preference, not an AA requirement); skip link; focus visible and not obscured on the dashboard 1440×900 (30 stops), the active lesson 390×844 (24) and the completion form 390×844 (30); route change focuses the h1; each form's own error summary is focused; decorative numbers hidden from the AX tree; polite status region; reduced motion disables animation.
- **Codex review:** skip link and Enter-to-`main`; the "⋯" modal keeps focus and Escape returns it; admin outcome focus sequence; focused error summaries; no duplicated decorative numbers; `lang=en` help; 0 s animation under reduced motion.
- **Not run:** axe-core (not available locally, not installed), screen readers, real devices, Windows high contrast, native zoom/OS text scaling, browsers other than Chromium. **No WCAG conformance claim.**

## 10. Pedagogical usability assessment

The design follows the accepted blueprint without changing it:
- One session per day, never stacked; no debt or "overdue" language.
- PS: 13 guided minutes (max 15) inside a flexible ~45 min. The timing is readable on paper (PS: 22 activity min + opening 2 + free play 10 + movement 5 + rest 5 + closing 1 = 45; GS: 34 + 3 + 4 + 4 = 45).
- 3–4 main activities; household, large-for-PS materials named on the dashboard; safety notes; a printer-free variant on every sample.
- The screen is for the parent only: "Poser l'écran" mode, no timers.
- French first; optional English help is flagged `lang=en`.
- Concept, French comprehension and French production are recorded **separately** in the app, in the spontaneous form and on paper (three rows on the A4 sheet).
- Completion ≠ mastery: saving a completion creates no observation. No percentages or rankings.
- Context-limited objectives are preparatory only (« Démontré » disabled).
- Independent calendar facets; nullable entry dates; the monthly gate (owner's own words, visibility scope, production separate, revision invalidation, no automatic next month).
- Every objective label is the approved `objective_fr`: PS 7 and GS 9 distinct EVAR notions, with the broader EVAR objective shown only as grouping context.

The sample French phrases are short and natural, but **they have not passed the linguistic gate of the monthly protocol**. They are UI samples only.

## 11. Illustration asset status

Three originals generated by **Codex** with its native image tool (no paid or external image API):

| Asset | Original | Derivatives | Use |
|---|---|---|---|
| `family-play` | 1536×1024, SHA-256 `4b0d3374…e1f0c7` | WebP 480/800/1200 | Dashboard hero (whole 3:2), "Poser l'écran", library, B dashboard. Mixed-size blocks: never used for counting |
| `three-cubes` | 1254×1254 RGBA, `9d4234b2…16bf566` | WebP 320/640/960 | PS activity, A4 sheet. Exactly 3 cubes |
| `seedling-care` | 1254×1254 RGBA, `20607619…861b25` | WebP 320/640/960 | GS activity, A4 sheet. 1 seedling, 1 pot, 1 watering can |

- The full generation prompts, source provenance, hashes and derivative sizes are in [`prototypes/phase2/assets/manifest.json`](prototypes/phase2/assets/manifest.json) and [`docs/design/ILLUSTRATION_GUIDELINES.md`](docs/design/ILLUSTRATION_GUIDELINES.md).
- Codex verified all 12 original/derivative hashes and dimensions, with alpha 0–255 kept on the object images. At closure, the three source PNGs are still byte-identical to Codex's native files.
- French alt text is present. Creator captions are not shown on parent task screens; provenance appears in the manifest, the guidelines, the hub and the admin Images tab.
- The people shown are fictional and decorative and are not assigned to PS or GS. No semantic edits were made, and Claude drew no illustration.
- No audio asset exists. Audio appears as a future resource, plus an optional browser-voice try-out labelled unverified.

## 12. Defects identified and corrected

**From Codex's first real-browser review (design-01 → corrected in design-02, re-reviewed by Codex: PASS):**

| # | Finding | Correction | Verified by |
|---|---|---|---|
| 1 | EVAR labels used the broad `evar_objective_fr` (3 headings ×3 instead of 9 GS notions; also PS 7, GS bridges) | Label = `objective_fr`; EVAR objective kept as a separate grouping field; only derivative data regenerated | Generator assertions; self-check; Codex categories 5 and 18 |
| 2 | Dashboard action below the fold at all 4 viewports; « 4 objets » inaccurate | Task-first hero with « 4 éléments à préparer » + named chips and one action; illustration after/beside, whole 3:2 | Self-check 8/8; Codex category 7 |
| 3 | 3 956 px completion page | Three labelled selects (default « Non observé »), collapsed help and second observation, compact sticky Save | Self-check; Codex category 6 (1 851 px) |
| 4 | Phone footer ~260/180 px; clipped sidebar footer; B crops faces; « Noter » loops; goal numbers read twice | Two-row 107 px footer; sidebar height fix; B whole 3:2 + honest A handover; `<ol>` with empty-alt counters | Self-checks; Codex categories 8, 10, 13 |
| 5 | « se gagne »; creator captions on parent screens; stale admin focus; invented 20-character rule; « Séances (44) » | « s'observe »; captions moved to provenance surfaces; per-form summaries + outcome focus; non-blank rule; « Créneaux prévus (44) » | Self-checks; Codex category 9 |
| 6 | A4 sheet lacked French production; timing not readable on paper | Three observation rows; one timing line summing to 45 min; still 1 page | pypdf + Poppler; Codex category 20 |
| 7 | Screenshot method resized the viewport to the document height, hiding fold/footer problems; zoom check mislabelled | Fixed-viewport matrix, separate `_full` files, recorded metadata; « layout/zoom-equivalent » label | Codex category 20 (116/116 dimensions match) |
| 8 | Documentation claims | Docs aligned with the implementation; unverified `file://` claim removed; exact sample counts; optional preferences not gates; speculative clothing remark removed | This closure |

Also fixed in design-02 (found by the new checks): A09 « Aperçu A4 » clipped at 320–390; B « Ressources » tab in a scroll-only strip at 360; GS A4 sheet opened with PS selected. One QA run aborted on a transient `h1` wait timeout; the immediate re-run passed with no code change.

**Found by Claude in design-01 before Codex's review** (kept for history): hero title size, banner crop, unbalanced columns, tag overflow, desktop "⋯", calendar toolbar and weekend headers at 390, prototype strip at 320, lesson top-bar overflow, A4 preview reflow, A4 on 2 pages, two `h1` on the A4 page, small targets, B header/tile/link issues, admin card stretch, nested guillemets, « 1 découvertes », wrong paused seed, restartable finished lesson, and four QA-tool defects.

**Design-03 (this closure):** no remaining real defect found. No prototype code changed.

## 13. Remaining limitations and risks

- Chromium only (Claude: headless Chrome 156 on macOS; Codex: in-app browser). No real devices, Safari/Firefox, axe-core, screen reader, native zoom or OS text-scaling test ([R9](docs/RISKS.md)).
- The long-French stress title/goal moves the dashboard action below the first viewport (it wraps without horizontal overflow). Default PS/GS content fits all four viewports. Typography is not shrunk to hide this; real titles are expected to be short.
- B has 3 screens; its Calendrier/Progrès/Ressources and « Noter » links open Direction A and say so.
- Fonts depend on local system fonts (Iowan/Palatino → Georgia fallback).
- The "missed (information only)" participation facet is implemented but not shown in the seed data.
- Holiday names are not displayed (not in the verified sources); only "jour férié légal" and the ordinance rule.
- The transparent cut-outs show faint fringes on dark backgrounds (not used in the prototypes); left unedited.
- The evidence volume (116 self PNGs and 2 PDFs; 42 copied Codex files, of which 32 are images) should be considered before any future commit.
- The local preview is a scratch convenience, not a deployment. At closure it was renewed for a bounded 2-hour window (see `/private/tmp/teka-phase2-audit/prototype-ready.json`). If it is down, restart it with the command in §6.

None of these blocks the owner's review. The owner's normal review is a process step, not a factual blocker.

## 14. Recommendation for Phase 3

**Owner decision requested (one decision):** accept the Phase 2 package, or request a revision. Optional tastes (A, B or a blend; the four mobile tabs; the 44 px preference; serif headings; a browser-voice try-out) can be stated in the same review. None of them is a separate approval gate ([`DESIGN_TO_IMPLEMENTATION_HANDOFF.md`](docs/design/DESIGN_TO_IMPLEMENTATION_HANDOFF.md#owner-review)).

**Only if the owner later authorises it**, Phase 3 would build the local MVP foundation from [`docs/design/DESIGN_TO_IMPLEMENTATION_HANDOFF.md`](docs/design/DESIGN_TO_IMPLEMENTATION_HANDOFF.md): tokens, components, routes and data contracts, private parent access and a local database, plus axe-core and screen-reader QA. Real monthly lessons, production deployment and any VPS/DNS change remain separately gated. Phase 3 is not started.

## 15. Overall verdict

**PASS: the Phase 2 product-design package is complete and ready for the owner's review.**

- Deliverables complete: 2 rendered directions (A: 11 screens; B: 3), the review hub, 10 design documents, 3 native Codex illustrations with full-prompt provenance, tooling, and self and independent evidence.
- Claude self-QA: 90/90 automated checks; token contrast: 49/49.
- Codex independent prototype/design review: PASS on 20 documented review categories (not automated tests).
- Accepted Phase 1 baseline byte-identical; baseline commit `d2c3d5a` pushed and verified; no additional commit or push. The Phase 2 design changes remain local and uncommitted.
- Direction A is **proposed**. **The owner has not approved Phase 2.** Phase 3 is not authorised.

**Phase 2 stop.** No further work proceeds until the owner reviews this package.
