# Design system (Direction A, proposed)

> Source of truth for values: [`prototypes/phase2/a/tokens.css`](../../prototypes/phase2/a/tokens.css). Contrast arithmetic: `python3 tools/design/check_contrast.py` (49/49 token pairs pass). The rendered-page contrast check is in `tools/design/lib/audit.mjs`.

## Colour tokens

| Token | Value | Use | Contrast (measured) |
|---|---|---|---|
| `--canvas` | `#FAF8F2` | Page background | – |
| `--surface` | `#FFFFFF` | Cards, inputs | – |
| `--text` | `#203C35` | Body text | 11.24 on canvas |
| `--muted` | `#5B6862` | Secondary text | 5.49 canvas · 4.73 ochre tint |
| `--primary` / `--primary-hover` | `#254F43` / `#1C3F35` | Primary buttons, links, current nav | white on primary 9.22 |
| `--sage-tint` / `--sage-soft` | `#E4ECE4` / `#F0F4EF` | Current nav, notices, info cards | text 9.90 on sage |
| `--ochre-tint` / `--ochre-soft` / `--ochre-text` | `#F4E6CC` / `#FAF2E3` / `#6E5118` | "À reprendre", prototype strip, GS accent | ochre-text 5.97 on tint |
| `--clay` | `#B65F3B` | **Non-text** accents only (quote rule, bullets, holiday border) | 4.22 on canvas (≥ 3 for UI) |
| `--clay-text` | `#9A4A2B` | Clay-coloured text ("Extrait illustratif") | 5.84 on canvas |
| `--danger` / `--danger-tint` | `#A3341F` / `#FBEAE5` | Errors, invalidated acceptance | 5.87 on tint |
| `--control-border` | `#7A8780` | Inputs, secondary buttons, choices | 3.53 on canvas (≥ 3) |
| `--focus` | `#1D5C9E` | 3 px focus outline, 2 px offset | 6.43 on canvas |
| `--level-ps` / `--level-gs` | `#4E7A62` / `#94682A` | Level marks (circle / diamond) | ≥ 4.9 on white |

Adaptations from the proposed palette: muted `#5E6B64` → `#5B6862` (the original was 4.53 on ochre tint, too close to 4.5); clay is **not** used for small text (4.22 < 4.5), so `--clay-text` was added. The focus outline sits on the page background, and filled buttons add an inner 2 px white ring, so the focus indicator never relies on dark-on-dark contrast.

PS/GS distinction: **shape + colour + text**: PS = circle, sage; GS = diamond, ochre. The text label is always present. No gendered colours, characters or roles.

## Typography

| Role | Font | Size |
|---|---|---|
| Display / h1 | Serif stack `Iowan Old Style, Palatino, Georgia` (local only, no web fonts) | `clamp(1.875rem → 2.75rem)` |
| h2 / card titles | Serif | `clamp(1.625 → 2rem)` / 1.375rem |
| h3, labels | `system-ui` 650 | 1.125rem / 0.8125rem caps |
| Body | `system-ui` 400, line-height 1.55 | **16 px** minimum |
| Parent phrases ("Vous dites") | Serif 1.375rem | – |
| Metadata | 13–15 px, never for instructions | – |

French typography: the renderer inserts non-breaking spaces before `? ! ; : »` and after `«`, and uses `’` apostrophes (`fr()` in `app.js`).

## Spacing, radius, elevation

4 px base: `--s-1…--s-16` = 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px. Section rhythm uses `clamp(18px, 2.4vw, 28px)` gaps. Radius: 6 / 10 / 16 / 24 / pill. Shadows: `--shadow-1` (cards, barely visible) and `--shadow-2` (reserved). The dialog uses a soft 30/80 px shadow.

## Breakpoints and grid

| Width | Layout |
|---|---|
| ≥ 1100 | Sidebar 236 px + content max 1120 px; dashboard 2 columns (fluid + 290–340 px side); calendar grid + sticky day panel |
| 900–1099 | Sidebar remains; dashboard and calendar become one column; side cards auto-fit |
| ≥ 640 | Dashboard hero: task column + illustration column (below 640 the illustration follows the task) |
| < 900 | Sidebar → bottom tab bar; top bar shows brand, PS/GS switcher, "⋯" |
| < 560 | Switcher shows "PS/GS" (full label kept for screen readers); one-letter weekday headers; dialogue labels stack; full-width primary buttons |
| ≤ 360 | Brand text hidden (logo mark kept) |

Grids use `repeat(auto-fit, minmax(min(100%, N), 1fr))`, so content reflows down to 320 px without breakpoints-per-card.

## Components and states

| Component | Notes and states |
|---|---|
| Buttons | Primary (filled), secondary (outlined), quiet (text), danger (outlined red), `btn-lg` 54 px. All ≥ 44 px high; hover darkens; focus = outline + inner ring; disabled = 50 % opacity + `not-allowed` |
| Navigation | Sidebar links and tabs use `aria-current="page"` + background + weight + left bar (not colour alone). Sub-navigation pills and chip filters are 44 px |
| Child switcher | `role=group` with two `aria-pressed` buttons; focus is kept after switching; a polite announcement is made |
| Lesson hero card | **Task first:** eyebrow (level · séance du jour), serif title, one goal sentence, duration line, « N éléments à préparer · prep min » + **material chips** (short names), one primary button, sample label. Illustration after the task on phones and beside it from 640 px, always the whole 3:2 scene (no crop, no caption). Guard: the action is inside the first viewport at 360×800–1440×900 for PS and GS |
| Budget bar | On the preparation page: guided / free / rest segments, `role=img` with a text label, plus a legend |
| Lesson action bar | Sticky; two groups in DOM order: [Précédent, **Activité suivante**] and [Passer cette activité, Terminer maintenant]. Phones: two rows, 107 px total, 44 px targets; wide screens: one line |
| Plan list | Minutes · segment · kind pill (Avec vous / Libre / Pause) |
| Stepper | 4 numbered 44 px links: current = filled, done = check, skipped = dashed; `aria-current="step"` |
| Dialogue card | "Vous dites" (serif, primary) · "L'enfant" (italic, the expected answer) · "Vous reprenez" (recast) |
| Progress indicators | **Qualitative only**: a 3-segment track for the concept (Pas encore vu → En cours → Démontré) always paired with its text; French comprehension and production as text. No percentages, no completion-as-mastery |
| Calendar day | Button with an aria-label of the full facet sentence; marks: hollow dot eligible, filled dot example available, check done, half-dot partial, pause, curved arrow done instead; hatched dashed cell for weekend; clay dashed border + "Férié" for holiday; ochre top band for school break |
| Facet list | `dl` rows: Date · Contenu · Entrée de l'enfant · Participation · Revisites, never merged |
| Form controls | 46 px inputs and selects, 1.5 px border; radio/checkbox "choice" chips (44 px) with a visible native-like indicator; hint text; inline error with icon; `aria-invalid`/`aria-describedby`; one error summary **per form** (unique id) with links, focused on that form's failed submit |
| Observation dimensions | One labelled `<select>` per dimension (La notion · Compréhension du français · Expression en français; Aide reçue in a disclosure with the note), each defaulting to « Non observé ». Options impossible in context (e.g. « Démontré » for a context-limited objective) are disabled and say « (impossible ici) ». Shared by the end-of-lesson and spontaneous forms |
| Form action bar | Sticky 44 px Save + secondary link in a 61 px bar on phones, reusing the lesson action bar's surface |
| Dialogs | Native `<dialog>` + `showModal()`: focus moves inside and returns to the opener; Escape closes; "Poser l'écran" is a full-screen dialog variant |
| Notices | Sage (info), ochre (attention/limits), danger (invalidated or error) |
| Empty | Dashed panel, icon, title, helpful sentence, one action |
| Loading | Skeleton blocks + `role=status aria-busy=true` + a text label; the shimmer stops under reduced motion |
| Error | `role=alert` panel with a "Réessayer" link; it reassures that notes are not lost |

## Motion

Only a 220 ms fade/rise on page change and 160 ms colour transitions. With `prefers-reduced-motion: reduce`, both and the skeleton shimmer are off (verified in QA).

## Illustration usage

See [`ILLUSTRATION_GUIDELINES.md`](ILLUSTRATION_GUIDELINES.md). Illustrations appear at most once per screen and only when they help: the dashboard hero (after the task), an object for an activity, the A4 sheet. Parent screens carry no creator captions; provenance is in the admin Images tab, the hub and the manifest.

## Printable A4 layout

`@page { size: A4; margin: 0 }`. The sheet itself carries 10/13/8 mm padding and a 9.6 pt body (9 pt metadata). Structure: a header with the title, duration and a **"Prototype · exemple non validé" stamp**; **one timing line** that adds up on paper (PS: « 4 activités 22 min + rituel d'ouverture 2 + jeu libre 10 + pause mouvement 5 + repos et boisson 5 + rituel de fin 1 = 45 min · dont 13 min guidées »; GS: « 4 activités 34 min + rituel d'ouverture 3 + pause mouvement 4 + transitions et eau 4 = 45 min »); a three-column block (objectives | materials with tick boxes | grayscale illustration 32 mm); 4 numbered activities (title, mode and minutes, steps, one phrase → recast); an optional observation box with **three separate rows**: Notion (pas encore vu / en cours / démontré), Compréhension du français (a compris / modèle / mot en anglais), Expression en français (sans paroles / anglais ou mélange / mots / phrase); a "Sans imprimante" box; a footer with safety and the sample notice. Print hides every app element (`.sidebar, .topbar, .tabbar, .proto-strip, .sheet-toolbar, .page-head`). Each block uses `break-inside: avoid`. Verified: both sample sheets = **1 A4 page** (≈ 277 mm of content), read back with pypdf (text includes the stamp, the three rows and the timing line; no URL) and rasterised with Poppler (`evidence/self/print/`). Codex independently rasterised and read both final PDFs: one A4 page each (594.96 × 841.92 pt), all three observation dimensions, the complete 45-minute budget, the demonstration stamp, safety and the printer-free variant, with no URL header or clipping (`evidence/codex/checks/codex-print-check.json`, `evidence/codex/final/final-print-{ps,gs}.png`).
