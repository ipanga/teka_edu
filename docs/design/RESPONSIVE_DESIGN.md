# Responsive design

> Self-verified by Claude in headless Chrome 156 (macOS) at **fixed viewports 360×800, 390×844, 768×1024 and 1440×900** (all 11 A screens + 3 B screens, viewport-only screenshots, DPR 1; the window is never resized to the document height), plus 320 CSS px and 640 CSS px at DPR 2 for all 11 A screens. Results: `evidence/self/qa-results.json`. Independently reviewed by Codex in its in-app Chromium browser at the same four viewports plus 320 and 640 CSS px views: [`evidence/codex/README.md`](evidence/codex/README.md).

## Rules

| Rule | Implementation |
|---|---|
| Mobile first, task first | The dashboard hero puts title, goal, duration, named materials and the one primary action first; the family illustration follows on phones (whole 3:2) and sits beside the task from 640 px. The detailed budget bar is on the preparation page |
| Four primary destinations on mobile | Aujourd'hui · Calendrier · Progrès · Ressources; everything else in "⋯" or in context |
| No horizontal scrolling, no clipped controls | `minmax(0, 1fr)` grids (including single-column card grids, so an image's intrinsic width cannot widen a card), `auto-fit` card grids, wrapping toolbars; tables live inside a scroll container (admin only, 2-D data is allowed by SC 1.4.10). QA measures each control's bounding box, not only document overflow |
| Lesson on a phone | The tab bar is hidden. A sticky two-row action bar (Précédent · Activité suivante / Passer · Terminer maintenant) is **107 px** at 360 and 390 px, with 44 px targets; at 320 px it wraps to a third row (151 px) without overflow. Step dots and buttons are 44 px; the screen-away mode is one tap away. The header shows a short level badge (« PS »), not the technical demo id |
| End of lesson on a phone | One compact observation (three selects), help/note and further observations collapsed; a 61 px sticky bar holding a 44 px **Enregistrer** button (y 792–836 at 390×844) |
| Desktop sidebar | Sticky, `height: calc(100vh - prototype strip)` with its own scroll, so the Administration link at the foot is never cut off (max bottom 880 px in a 900 px viewport) |
| Calendar on a phone | The 7-column grid keeps weekdays wide and weekends narrow (≥ 28 px); one-letter weekday headers; text labels move into each day's accessible name; the selected-day panel sits below and receives focus on selection |
| Paper preview on a phone | The A4 sheet keeps its real 210 mm layout and is scaled (CSS `zoom`) to the available width, so mobile shows what will print |
| Images | `srcset` + `sizes`, WebP 320–1200 px, lazy loading, explicit width/height to avoid layout shift; the family scene is never cropped |
| Sticky elements | Top bar, tab bar, lesson and form action bars; `scroll-padding-top/bottom` keeps focused fields visible above them |

## Breakpoints

| Name | Width | Main change |
|---|---|---|
| XS | ≤ 360 | Brand word hidden in the top bar |
| S | < 560 | Short labels (PS/GS, L M M…), stacked dialogue labels, full-width large buttons, two-row lesson action bar |
| — | ≥ 640 | Dashboard hero splits into task (left) and illustration (right) |
| M | < 900 | Sidebar → tab bar |
| L | < 1100 | Dashboard/calendar in one column; side cards auto-fit |
| XL | ≥ 1100 | Full two-column layouts |

Direction B: below 480 px its four top destinations become an equal 4-column row (all visible, no scroll-only tab).

## Self-verification summary (Claude, not Codex)

| Check | Result |
|---|---|
| Horizontal overflow, 56 fixed-viewport matrix captures (14 screens × 4 viewports) | 0 |
| Controls outside the viewport horizontally (bounding boxes) | 0 (this check found and led to fixing a clipped « Aperçu A4 » button in A09 and B's scroll-only « Ressources » tab at 360 px) |
| Controls clipped inside fixed/sticky bars | 0 |
| Dashboard primary action + last material chip above the fold (PS and GS × 4 viewports) | 8/8 (e.g. 360×800 PS: action bottom 687 px, usable 737 px) |
| Mobile lesson action bar height at 360 / 390 | 107 / 107 px |
| Completion page height at 390×844 | 1 851 px (was 3 956 px) |
| 320 CSS px reflow, 11 screens | 0 overflow, 0 clipped controls |
| 640 CSS px at DPR 2, 11 screens | 0 overflow, 0 clipped controls. This is a **layout/zoom-equivalent** test (the CSS width of a 1280 px window at 200 %), not native browser keyboard zoom and not an OS text-resize test |
| Long French text at 360 px (dashboard, overview) | Wraps, 0 overflow. With the ~130-character stress title, the dashboard action falls below the fold at 360×800 (bottom 866 px vs 737 px); recorded, not hidden |
| Real devices, Safari/Firefox, Android Chrome, native zoom, OS text size | **Not tested** (only headless Chrome on macOS) |

## Independent review (Codex)

| Check | Result |
|---|---|
| Dashboard primary action, PS and GS × 4 viewports | Whole action above the tab bar/viewport edge, named materials before it. PS bottoms 687.34 / 626.78 / 592.89 / 650.39 px; GS 723.34 / 639.53 / 641.64 / 699.14 px (360 / 390 / 768 / 1440) |
| Lesson footer | 107 px at 360 and 390 (four 44 px actions); 151 px with a third row at 320, no overflow; 44 px « Plus » fits at 320/360/390 |
| Completion at 390×844 | 1 851 px (3 956 px initially); 44 px Save visible at y 792–836 |
| Small-screen bounds | Direction B: all four links fit at 360 (79×44 px each); « Aperçu A4 » fits at 320 (left 35, right 285) |
| 640 CSS px calendar, 320/390 CSS px long French | No horizontal overflow. The long stress title/goal needs vertical scrolling to reach the action: an honest limitation, not a reason to shrink or truncate type |
| Zoom | The 640 CSS px views are **layout-equivalent** to 200 % zoom of a 1280 px window. Native keyboard zoom produced no observable change in Codex's in-app browser, so native zoom and OS text scaling remain **unverified** |
