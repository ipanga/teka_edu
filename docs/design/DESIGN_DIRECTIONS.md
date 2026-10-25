# Design directions

> Two rendered directions. **Direction A is Codex's proposed recommendation; the owner has not chosen.** Screenshots: `evidence/self/screens/A01…A11_*.png` and `B01…B03_*.png` at 360×800, 390×844, 768×1024 and 1440×900. Codex's independent captures: `evidence/codex/final/final-a-dashboard-{360,390,768,1440}.jpg`, `final-b-desktop.jpg`, `final-b-mobile-360.jpg`.

## A · « L'Atelier clair » (recommended, proposed)

| Aspect | Choice |
|---|---|
| Palette | Warm ivory canvas `#FAF8F2`, forest text `#203C35`, primary `#254F43`, sage tint `#E4ECE4`, ochre tint `#F4E6CC`, clay accent `#B65F3B` (non-text only; text uses `#9A4A2B`) |
| Type | Editorial serif headings (Iowan Old Style → Palatino → Georgia, all local system fonts) with a system sans body at 16 px |
| Composition | Slim left sidebar on desktop; a **task-first hero** (title, one goal, duration, named material chips, one primary button) with the whole family illustration beside it (after it on phones); a side column for "À reprendre" and the week; a three-card row (materials with notes, observations, programme) |
| Mobile | 4-tab bar, a compact top bar with the PS/GS switcher and a "⋯" menu; the lesson hides the tab bar and uses a sticky action bar |
| Character | A calm "atelier": paper, wood, plants. Warm and adult, never childish |

## B · « Carnet azur » (comparison)

| Aspect | Choice |
|---|---|
| Palette | Bright paper `#F7F9FC`, ink blue `#12305A`, blue `#1F4E8C`, azure tint, one warm accent `#C7781E` |
| Type | Contemporary geometric sans (Avenir Next → Segoe UI → system), heavy weights, big rounded numerals |
| Composition | Top navigation; a newspaper-like masthead with an oversized date; a numbered **journey strip** (0 Préparer → 1–4 → ✓ Noter); a modular tile grid; a notebook-style overview with a numbered index; activity dialogue as **chat bubbles** |
| Scope | Three comparison screens (dashboard, overview, active lesson) with in-memory state. Links to calendar/progress/resources go to Direction A, and the « Noter » step / « Terminer et noter (direction A) » say that they open Direction A's observation screen. The family illustration is shown whole (3:2) in a wide tile |

B is not a recolour of A: it differs in navigation (top vs. side), hierarchy (date-first masthead vs. activity-first hero), typography (geometric sans vs. serif/sans pairing) and lesson composition (journey tiles and chat bubbles vs. steps and a dialogue card).

## Comparison and recommendation

| Criterion (from the owner request) | A | B |
|---|---|---|
| Warm, refined colours | Strong: warm neutrals, restrained accents | Bright and clean, cooler; the warm accent is small |
| Excellent typography | Serif/sans pairing gives an editorial, premium feel | Clear, but closer to a productivity tool |
| Calm, one clear action | One primary action per screen; the journey is implicit | The journey strip is attractive but presents six equal-weight tiles |
| Off-screen learning | The hero illustration shows real play; "Poser l'écran" mode | The chat-bubble metaphor suggests talking to the screen |
| Not a generic dashboard | Clear | Tile grid edges towards a dashboard look at tablet widths |
| PS/GS distinction without stereotypes | Neutral shapes (circle / diamond) plus sage / ochre | Text-only distinction |
| Implementation risk | Low: standard components | Low |

**Recommendation (proposed): A.** It best matches "warm, refined, premium, not a dashboard", it keeps one clear action, and its visual language (paper, wood, plants) supports the off-screen promise. Elements worth borrowing from B, if the owner wishes: the numbered journey strip as an optional summary on the overview, and the large date numerals on tablet.

## Trade-offs accepted in A

- The serif depends on local system fonts. On systems without Iowan/Palatino it falls back to Georgia (tested on macOS Chrome only).
- The illustration costs vertical space on mobile, so it comes after the task and the primary action, shown whole at 3:2 and loaded lazily (`srcset`, 37–169 KB WebP). The design-01 banner-on-top layout pushed the primary action below the fold at all four reviewed viewports and was replaced.
- The sidebar is hidden below 900 px. Secondary pages move to "⋯", one tap deeper.
